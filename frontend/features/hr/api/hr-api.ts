import { apiRequest, type Page } from "@/shared/lib/api-client";
import type {
  CredentialsQuery,
  HrAttendance,
  HrAttendanceCorrection,
  HrCredential,
  HrLeaveApplication,
  HrLeaveBalance,
  HrLeaveType,
  HrLineItem,
  HrMonthAttendance,
  AttendanceTodayResponse,
  HrPayrollRun,
  HrPayrollRunDetail,
  HrPayslipDetail,
  HrRoster,
  HrSalaryStructure,
  HrShift,
  LeaveQuery,
  LeaveStatus,
  SelfAttendanceBody,
} from "../types";

const unwrap = <T,>(res: { data: T }) => res.data;

export interface ShiftBody {
  name: string;
  startTime: string;
  endTime: string;
}

export interface RosterBody {
  departmentId: string;
  weekStart: string;
  entries: { staffId: string; shiftId: string; dutyDate: string }[];
}

export interface LeaveTypeBody {
  code: string;
  name: string;
  yearlyQuota: number;
  isPaid: boolean;
  eligibleSex: "ANY" | "FEMALE" | "MALE";
}

export interface ApplyLeaveBody {
  staffId?: string | null;
  leaveTypeId: string;
  fromDate: string;
  toDate: string;
  halfDay: boolean;
  reason: string | null;
}

export interface CorrectionBody {
  workDate: string;
  kind: "ON_DUTY" | "MISSED_PUNCH";
  checkInTime: string;
  checkOutTime: string;
  reason: string;
}

export interface CredentialBody {
  kind: string;
  number: string;
  authority: string;
  issuedOn: string | null;
  expiresOn: string | null;
}

export interface StructureBody {
  version?: number;
  basicMinor: number;
  allowances: HrLineItem[];
  deductions: HrLineItem[];
  pfRateBp: number;
  esiRateBp: number;
}

export const hrApi = {
  listShifts: () => apiRequest<Page<HrShift>>("/hr/shifts", { query: { page: 1, pageSize: 100 } }),
  createShift: (body: ShiftBody, idempotencyKey?: string) => apiRequest<{ data: HrShift }>("/hr/shifts", { method: "POST", body, idempotencyKey }).then(unwrap),
  roster: (departmentId: string, weekStart: string) => apiRequest<{ data: HrRoster }>("/hr/roster", { query: { departmentId, weekStart } }).then(unwrap),
  saveRoster: (body: RosterBody) => apiRequest<{ data: HrRoster }>("/hr/roster", { method: "PUT", body }).then(unwrap),

  checkIn: (staffId: string, idempotencyKey?: string) => apiRequest<{ data: HrAttendance }>("/hr/attendance/check-in", { method: "POST", body: { staffId }, idempotencyKey }).then(unwrap),
  checkOut: (staffId: string, idempotencyKey?: string) => apiRequest<{ data: HrAttendance }>("/hr/attendance/check-out", { method: "POST", body: { staffId }, idempotencyKey }).then(unwrap),
  month: (staffId: string, month: string) => apiRequest<{ data: HrMonthAttendance }>("/hr/attendance", { query: { staffId, month } }).then(unwrap),
  // GPS required: the body carries where the device is (see shared/lib/geolocation.ts).
  selfCheckIn: (body: SelfAttendanceBody, idempotencyKey?: string) =>
    apiRequest<{ data: HrAttendance }>("/hr/me/attendance/check-in", { method: "POST", body, idempotencyKey }).then(unwrap),
  selfCheckOut: (body: SelfAttendanceBody, idempotencyKey?: string) =>
    apiRequest<{ data: HrAttendance }>("/hr/me/attendance/check-out", { method: "POST", body, idempotencyKey }).then(unwrap),
  selfMonth: (month: string) => apiRequest<{ data: HrMonthAttendance }>("/hr/me/attendance", { query: { month } }).then(unwrap),
  selfToday: () => apiRequest<{ data: AttendanceTodayResponse | null }>("/hr/me/attendance/today").then(unwrap),

  ownCorrections: (query: { page: number; pageSize: number }) => apiRequest<Page<HrAttendanceCorrection>>("/hr/me/attendance/corrections", { query: { ...query } }),
  listCorrections: (query: { page: number; pageSize: number; status?: LeaveStatus }) => apiRequest<Page<HrAttendanceCorrection>>("/hr/attendance/corrections", { query: { ...query } }),
  requestCorrection: (body: CorrectionBody, idempotencyKey?: string) =>
    apiRequest<{ data: HrAttendanceCorrection }>("/hr/me/attendance/corrections", { method: "POST", body, idempotencyKey }).then(unwrap),
  decideCorrection: (id: string, decision: "approve" | "reject" | "cancel", version: number, note: string | null) =>
    apiRequest<{ data: HrAttendanceCorrection }>(`/hr/attendance/corrections/${id}/${decision}`, { method: "POST", body: decision === "cancel" ? { version } : { version, note } }).then(unwrap),

  leaveTypes: () => apiRequest<{ data: HrLeaveType[] }>("/hr/leave-types").then(unwrap),
  createLeaveType: (body: LeaveTypeBody, idempotencyKey?: string) => apiRequest<{ data: HrLeaveType }>("/hr/leave-types", { method: "POST", body, idempotencyKey }).then(unwrap),
  listLeave: (query: LeaveQuery) => apiRequest<Page<HrLeaveApplication>>("/hr/leave", { query: { ...query } }),
  ownLeave: (query: { page: number; pageSize: number }) => apiRequest<Page<HrLeaveApplication>>("/hr/me/leave", { query: { ...query } }),
  ownBalance: (year: number) => apiRequest<{ data: HrLeaveBalance }>("/hr/me/leave/balance", { query: { year } }).then(unwrap),
  applyLeave: (body: ApplyLeaveBody, idempotencyKey?: string) => apiRequest<{ data: HrLeaveApplication }>("/hr/leave", { method: "POST", body, idempotencyKey }).then(unwrap),
  decideLeave: (id: string, decision: "approve" | "reject", version: number, note: string | null) =>
    apiRequest<{ data: HrLeaveApplication }>(`/hr/leave/${id}/${decision}`, { method: "POST", body: { version, note } }).then(unwrap),
  cancelLeave: (id: string, version: number) => apiRequest<{ data: HrLeaveApplication }>(`/hr/leave/${id}/cancel`, { method: "POST", body: { version } }).then(unwrap),

  listCredentials: (query: CredentialsQuery) => apiRequest<Page<HrCredential>>("/hr/credentials", { query: { ...query } }),
  createCredential: (body: CredentialBody & { staffId: string }, idempotencyKey?: string) =>
    apiRequest<{ data: HrCredential }>("/hr/credentials", { method: "POST", body, idempotencyKey }).then(unwrap),
  uploadCredentialDocument: (id: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return apiRequest<{ data: HrCredential }>(`/hr/credentials/${id}/document`, { method: "PUT", body: form }).then(unwrap);
  },

  listStructures: (query: { page: number; pageSize: number }) => apiRequest<Page<HrSalaryStructure>>("/hr/salary-structures", { query: { ...query } }),
  saveStructure: (staffId: string, body: StructureBody) => apiRequest<{ data: HrSalaryStructure }>(`/hr/salary-structures/${staffId}`, { method: "PUT", body }).then(unwrap),
  listRuns: (query: { page: number; pageSize: number }) => apiRequest<Page<HrPayrollRun>>("/hr/payroll-runs", { query: { ...query } }),
  createRun: (body: { year: number; month: number }, idempotencyKey?: string) =>
    apiRequest<{ data: HrPayrollRunDetail }>("/hr/payroll-runs", { method: "POST", body, idempotencyKey }).then(unwrap),
  getRun: (id: string) => apiRequest<{ data: HrPayrollRunDetail }>(`/hr/payroll-runs/${id}`).then(unwrap),
  recomputeRun: (id: string, version: number) => apiRequest<{ data: HrPayrollRunDetail }>(`/hr/payroll-runs/${id}/recompute`, { method: "POST", body: { version } }).then(unwrap),
  finaliseRun: (id: string, version: number) => apiRequest<{ data: HrPayrollRunDetail }>(`/hr/payroll-runs/${id}/finalise`, { method: "POST", body: { version } }).then(unwrap),
  getPayslip: (id: string) => apiRequest<{ data: HrPayslipDetail }>(`/hr/payslips/${id}`).then(unwrap),
};
