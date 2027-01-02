// Response types of the HR API, matching backend/openapi.yaml (HR tag). Money is paise.

export type LeaveStatus = "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
export type PayrollStatus = "DRAFT" | "FINALISED";
export type CredentialStatus = "VALID" | "EXPIRING" | "EXPIRED" | "NO_EXPIRY";
export type DayStatus = "PRESENT" | "ON_DUTY" | "HALF_DAY" | "ABSENT" | "LEAVE" | "OFF";
// Why a day needs filling in: hospital work away from the hospital, or a check-in/out that did not record.
export type CorrectionKind = "ON_DUTY" | "MISSED_PUNCH";

export interface NamedRef {
  id: string;
  name: string | null;
}

export interface HrShift {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
  crossesMidnight: boolean;
  isActive: boolean;
  version: number;
}

export interface HrRoster {
  departmentId: string;
  weekStart: string;
  weekEnd: string;
  entries: { id: string; staffId: string; staffName: string | null; shiftId: string; shiftName: string; dutyDate: string }[];
  warnings: { staffId: string; staffName: string | null; message: string }[];
}

export interface HrAttendance {
  id: string;
  staffId: string;
  workDate: string;
  checkInAt: string;
  checkOutAt: string | null;
  source: "SELF" | "HR" | "REGULARISED";
  note: string | null;
  // The approved on-duty / missed-punch request that set these times.
  correctionId: string | null;
  // Where a self check-in / check-out was done from. Null for HR-marked times.
  checkInLocation: HrAttendanceLocation | null;
  checkOutLocation: HrAttendanceLocation | null;
  version: number;
}

export interface HrAttendanceLocation {
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  distanceMeters: number | null;
  ip: string | null;
  userAgent: string | null;
}

// What a self check-in / check-out sends: the browser's GPS fix.
export interface SelfAttendanceBody {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  note?: string | null;
}

export interface HrMonthAttendance {
  staffId: string;
  staffName: string | null;
  month: string;
  days: {
    date: string;
    status: DayStatus;
    shifts: string[];
    // Minutes between check-in and check-out; null while still checked in or with no mark.
    workedMinutes: number | null;
    attendance: HrAttendance | null;
    leaveType: string | null;
    // The latest pending or approved on-duty / missed-punch request for the day.
    correction: { id: string; kind: CorrectionKind; status: "PENDING" | "APPROVED" } | null;
  }[];
  summary: { present: number; onDuty: number; halfDay: number; absent: number; onLeave: number; off: number; totalWorkedMinutes: number };
}

export interface HrAttendanceCorrection {
  id: string;
  staff: NamedRef;
  workDate: string;
  kind: CorrectionKind;
  checkInAt: string;
  checkOutAt: string;
  reason: string;
  status: LeaveStatus;
  requestedByName: string | null;
  decidedByName: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  attendanceId: string | null;
  createdAt: string;
  version: number;
}

export interface HrLeaveType {
  id: string;
  code: string;
  name: string;
  yearlyQuota: number;
  isPaid: boolean;
  eligibleSex: "ANY" | "FEMALE" | "MALE";
  isActive: boolean;
  version: number;
}

export interface HrLeaveApplication {
  id: string;
  staff: NamedRef;
  leaveType: { id: string; code: string; name: string; isPaid: boolean };
  fromDate: string;
  toDate: string;
  halfDay: boolean;
  days: number;
  reason: string | null;
  status: LeaveStatus;
  appliedByName: string | null;
  decidedByName: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
  version: number;
}

export interface HrLeaveBalance {
  staffId: string;
  year: number;
  balances: { leaveType: HrLeaveType; quota: number; used: number; pending: number; remaining: number | null }[];
}

export interface HrCredential {
  id: string;
  staff: NamedRef;
  kind: string;
  number: string;
  authority: string;
  issuedOn: string | null;
  expiresOn: string | null;
  status: CredentialStatus;
  document: { fileName: string | null; mimeType: string | null; sizeBytes: number | null } | null;
  version: number;
}

export interface HrLineItem {
  name: string;
  amountMinor: number;
}

export interface HrSalaryStructure {
  id: string;
  staff: NamedRef;
  basicMinor: number;
  allowances: HrLineItem[];
  allowancesMinor: number;
  deductions: HrLineItem[];
  pfRateBp: number;
  esiRateBp: number;
  version: number;
}

export interface HrPayrollRun {
  id: string;
  runNumber: string;
  year: number;
  month: number;
  status: PayrollStatus;
  grossMinor: number;
  netMinor: number;
  finalisedAt: string | null;
  version: number;
}

export interface HrPayslip {
  id: string;
  runId: string;
  staffId: string;
  staffName: string;
  daysInMonth: number;
  absentDays: number;
  unpaidLeaveDays: number;
  payableDays: number;
  earnings: HrLineItem[];
  deductions: HrLineItem[];
  grossMinor: number;
  totalDeductionsMinor: number;
  netMinor: number;
}

export interface HrPayrollRunDetail extends HrPayrollRun {
  payslips: HrPayslip[];
}

export interface HrPayslipDetail extends HrPayslip {
  run: HrPayrollRun;
}

export interface LeaveQuery {
  page: number;
  pageSize: number;
  status?: LeaveStatus;
  sort?: string;
}

export interface CredentialsQuery {
  page: number;
  pageSize: number;
  search?: string;
  expiring?: "true";
  sort?: string;
}

export const LEAVE_STATUS_LABELS: Record<LeaveStatus, string> = { PENDING: "Pending", APPROVED: "Approved", REJECTED: "Rejected", CANCELLED: "Cancelled" };
export const LEAVE_STATUS_TONES = { PENDING: "warning", APPROVED: "success", REJECTED: "critical", CANCELLED: "neutral" } as const;
export const CREDENTIAL_LABELS: Record<CredentialStatus, string> = { VALID: "Valid", EXPIRING: "Expiring soon", EXPIRED: "Expired", NO_EXPIRY: "No expiry" };
export const CREDENTIAL_TONES = { VALID: "success", EXPIRING: "warning", EXPIRED: "critical", NO_EXPIRY: "neutral" } as const;
export const DAY_LABELS: Record<DayStatus, string> = { PRESENT: "Present", ON_DUTY: "On duty", HALF_DAY: "Half day", ABSENT: "Absent", LEAVE: "On leave", OFF: "Off" };
// On duty is primary (teal): worked, but away or filled in, so it reads apart from present green.
export const DAY_TONES = { PRESENT: "success", ON_DUTY: "primary", HALF_DAY: "warning", ABSENT: "critical", LEAVE: "info", OFF: "neutral" } as const;
export const CORRECTION_KIND_LABELS: Record<CorrectionKind, string> = { ON_DUTY: "On duty", MISSED_PUNCH: "Missed check-in/out" };
export const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// GET /hr/me/attendance/today: null for a login with no staff profile.
export interface AttendanceTodayResponse {
  state: "none" | "open" | "done";
  checkInAt: string | null;
  checkOutAt: string | null;
}
