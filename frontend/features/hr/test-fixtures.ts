// Test data for the HR feature's tests, shaped like the API's responses.
import type { HrAttendanceCorrection, HrLeaveApplication, HrLeaveBalance, HrSalaryStructure } from "./types";

export function structure(overrides: Partial<HrSalaryStructure> = {}): HrSalaryStructure {
  return {
    id: "struct-1",
    staff: { id: "staff-1", name: "Asha Nurse" },
    basicMinor: 3_000_000,
    allowances: [{ name: "HRA", amountMinor: 1_200_000 }],
    allowancesMinor: 1_200_000,
    deductions: [],
    pfRateBp: 1200,
    esiRateBp: 75,
    version: 3,
    ...overrides,
  };
}

export function leaveApplication(overrides: Partial<HrLeaveApplication> = {}): HrLeaveApplication {
  return {
    id: "leave-1",
    staff: { id: "staff-1", name: "Asha Nurse" },
    leaveType: { id: "lt-1", code: "CL", name: "Casual leave", isPaid: true },
    fromDate: "2026-12-10",
    toDate: "2026-12-11",
    halfDay: false,
    days: 2,
    reason: null,
    status: "PENDING",
    appliedByName: "Asha Nurse",
    decidedByName: null,
    decidedAt: null,
    decisionNote: null,
    createdAt: "2026-12-06T04:30:00Z",
    version: 1,
    ...overrides,
  };
}

export function correctionRequest(overrides: Partial<HrAttendanceCorrection> = {}): HrAttendanceCorrection {
  return {
    id: "corr-1",
    staff: { id: "staff-2", name: "Ravi Ward" },
    workDate: "2026-12-04",
    kind: "ON_DUTY",
    checkInAt: "2026-12-04T03:30:00Z",
    checkOutAt: "2026-12-04T12:00:00Z",
    reason: "Health camp at Narela",
    status: "PENDING",
    requestedByName: "Ravi Ward",
    decidedByName: null,
    decidedAt: null,
    decisionNote: null,
    attendanceId: null,
    createdAt: "2026-12-05T04:30:00Z",
    version: 1,
    ...overrides,
  };
}

export function leaveBalance(overrides: Partial<HrLeaveBalance["balances"][number]> = {}): HrLeaveBalance["balances"][number] {
  return {
    leaveType: { id: "lt-1", code: "CL", name: "Casual leave", yearlyQuota: 12, isPaid: true, eligibleSex: "ANY", isActive: true, version: 1 },
    quota: 12,
    used: 3,
    pending: 2,
    remaining: 7,
    ...overrides,
  };
}
