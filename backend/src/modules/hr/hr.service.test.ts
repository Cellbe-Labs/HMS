import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeCtx } from '../../test/context.ts';
import { mockDbModule } from '../../test/mock-db.ts';

vi.mock('../../database/client.ts', () => mockDbModule());
vi.mock('../../audit/index.ts', () => ({ auditService: { record: vi.fn() }, diffChanges: vi.fn(() => null) }));
vi.mock('../../common/file-storage.ts', () => ({ fileStorage: { put: vi.fn(), read: vi.fn() }, detectFileType: vi.fn(() => null) }));
vi.mock('../settings/index.ts', () => ({
  settingsService: {
    getHospitalSummary: vi.fn(async () => ({ name: 'City Hospital', timezone: 'Asia/Kolkata' })),
    // Hospital at Connaught Place, New Delhi; 300 m counts as inside.
    getHospitalLocation: vi.fn(async () => ({ latitude: 28.6315, longitude: 77.2167, geofenceRadiusMeters: 300 })),
    getDepartment: vi.fn(async () => ({ id: 'dept-1' })),
    nextId: vi.fn(async () => 'PAY-2026-000001'),
  },
}));
vi.mock('../auth/index.ts', () => ({ usersService: { names: vi.fn(async () => new Map()) } }));
vi.mock('../staff/index.ts', () => ({
  staffService: {
    names: vi.fn(async (_ctx: unknown, ids: string[]) => new Map(ids.map((id) => [id, `Name ${id}`]))),
    sexOf: vi.fn(async () => 'FEMALE'),
    list: vi.fn(async () => ({ data: [{ id: 'staff-me' }], meta: { page: 1, pageSize: 1, total: 1 } })),
    addLeaveFromHr: vi.fn(),
    cancelLeaveFromHr: vi.fn(),
  },
}));

const NOW = new Date('2026-12-06T06:00:00Z');

const leaveType = (o: Record<string, unknown> = {}) => ({ id: 'lt-1', code: 'CL', name: 'Casual leave', yearlyQuota: 12, isPaid: true, eligibleSex: 'ANY', isActive: true, version: 1, ...o });

function leave(o: Record<string, unknown> = {}) {
  return {
    id: 'leave-1',
    branchId: 'b',
    staffId: 'staff-other',
    leaveTypeId: 'lt-1',
    fromDate: new Date('2026-12-10T00:00:00Z'),
    toDate: new Date('2026-12-11T00:00:00Z'),
    halfDay: false,
    days: 2,
    reason: null,
    status: 'PENDING',
    appliedBy: 'user-other',
    decidedBy: null,
    decidedAt: null,
    decisionNote: null,
    createdAt: NOW,
    version: 1,
    leaveType: leaveType(),
    ...o,
  };
}

const noLocation = Object.fromEntries(
  ['In', 'Out'].flatMap((w) => ['Latitude', 'Longitude', 'AccuracyMeters', 'DistanceMeters', 'Ip', 'UserAgent'].map((f) => [`check${w}${f}`, null])),
);

function attendanceRow(o: Record<string, unknown> = {}) {
  return { id: 'att-1', staffId: 'staff-me', workDate: new Date('2026-12-06T00:00:00Z'), checkInAt: new Date('2026-12-06T04:11:00Z'), checkOutAt: null, source: 'SELF', note: null, version: 1, ...noLocation, ...o };
}

function correction(o: Record<string, unknown> = {}) {
  return {
    id: 'corr-1',
    branchId: 'b',
    staffId: 'staff-other',
    workDate: new Date('2026-12-04T00:00:00Z'),
    kind: 'ON_DUTY',
    checkInAt: new Date('2026-12-04T03:30:00Z'),
    checkOutAt: new Date('2026-12-04T12:00:00Z'),
    reason: 'Health camp at Narela',
    status: 'PENDING',
    requestedBy: 'user-other',
    decidedBy: null,
    decidedAt: null,
    decisionNote: null,
    attendanceId: null,
    createdAt: NOW,
    version: 1,
    ...o,
  };
}

vi.mock('./hr.repository.ts', () => ({
  hrRepository: {
    lockStaffDay: vi.fn(),
    findPendingCorrection: vi.fn(async () => null),
    activeCorrectionsBetween: vi.fn(async () => []),
    createCorrection: vi.fn(async (data: Record<string, unknown>) => correction(data)),
    findCorrection: vi.fn(async () => correction()),
    updateCorrection: vi.fn(async (_id: string, data: Record<string, unknown>) => correction(data)),
    listCorrections: vi.fn(async () => ({ rows: [], total: 0 })),
    lockStaffLeave: vi.fn(),
    findLeaveType: vi.fn(async () => leaveType()),
    listLeaveTypes: vi.fn(async () => [leaveType()]),
    activeLeaveBetween: vi.fn(async () => []),
    createLeave: vi.fn(async (data: Record<string, unknown>) => leave({ ...data, leaveType: leaveType() })),
    findLeave: vi.fn(async () => leave()),
    updateLeave: vi.fn(async (_id: string, data: Record<string, unknown>) => leave(data)),
    findShifts: vi.fn(async () => [{ id: 'sh-1', name: 'Night', startMinute: 1200, endMinute: 480, isActive: true }]),
    replaceRoster: vi.fn(),
    rosterForDepartment: vi.fn(async () => []),
    rosterForStaff: vi.fn(async () => []),
    findRun: vi.fn(),
    updateRun: vi.fn(),
    replacePayslips: vi.fn(),
    findAttendance: vi.fn(async () => null),
    attendanceBetween: vi.fn(async () => []),
    findOpenAttendance: vi.fn(async () => null),
    createAttendance: vi.fn(async (data: Record<string, unknown>) => ({ id: "att-1", note: null, version: 1, checkOutAt: null, ...data })),
    updateAttendance: vi.fn(async (_id: string, data: Record<string, unknown>) => ({ ...attendanceRow(), ...data, version: 2 })),
  },
}));

const { hrService, computePayslip, correctionTimes, dayStatus, findOverlaps, leaveDays, shiftSpan } = await import('./hr.service.ts');
const { hrRepository: repo } = await import('./hr.repository.ts');
const { auditService } = await import('../../audit/index.ts');
const { settingsService } = await import('../settings/index.ts');

const ctx = makeCtx(['hr.leave.apply', 'hr.leave.approve']);
// A GPS fix about 50 m from the hospital, accurate to 20 m.
const here = { note: null, latitude: 28.6319, longitude: 77.2168, accuracyMeters: 20 };

beforeEach(() => vi.clearAllMocks());

describe('roster rules', () => {
  it('a shift ending at or before its start ends the next day', () => {
    const night = shiftSpan('2026-12-07', { startMinute: 20 * 60, endMinute: 8 * 60 });
    expect(night.end - night.start).toBe(12 * 60);
  });

  it('finds a night shift overlapping the next morning', () => {
    const night = { id: 'n', name: 'Night', startMinute: 1200, endMinute: 480 };
    const morning = { id: 'm', name: 'Morning', startMinute: 420, endMinute: 840 };
    const evening = { id: 'e', name: 'Evening', startMinute: 840, endMinute: 1200 };
    const overlaps = findOverlaps([
      { staffId: 's1', dutyDate: '2026-12-07', shift: night },
      { staffId: 's1', dutyDate: '2026-12-08', shift: morning },
      { staffId: 's1', dutyDate: '2026-12-08', shift: evening },
    ]);
    expect(overlaps).toHaveLength(1);
    expect(overlaps[0]!.second.shift.name).toBe('Morning');
  });

  it('refuses duties outside the week', async () => {
    await expect(
      hrService.saveRoster(ctx, { departmentId: 'dept-1', weekStart: '2026-12-07', entries: [{ staffId: 's1', shiftId: 'sh-1', dutyDate: '2026-12-14' }] }),
    ).rejects.toMatchObject({ code: 'OUTSIDE_WEEK' });
  });
});

describe('leave', () => {
  it('counts inclusive days and half days', () => {
    expect(leaveDays('2026-12-10', '2026-12-12', false)).toBe(3);
    expect(leaveDays('2026-12-10', '2026-12-10', true)).toBe(0.5);
  });

  it('refuses an application over the remaining balance', async () => {
    vi.mocked(repo.activeLeaveBetween).mockResolvedValueOnce([]).mockResolvedValueOnce([leave({ status: 'APPROVED', fromDate: new Date('2026-03-01T00:00:00Z'), toDate: new Date('2026-03-10T00:00:00Z') })] as never);
    await expect(
      hrService.applyLeave(ctx, { staffId: null, leaveTypeId: 'lt-1', fromDate: '2026-12-10', toDate: '2026-12-12', halfDay: false, reason: null }),
    ).rejects.toMatchObject({ code: 'INSUFFICIENT_BALANCE' });
  });

  it('refuses a leave type that does not fit the staff member (paternity for a woman)', async () => {
    vi.mocked(repo.findLeaveType).mockResolvedValueOnce(leaveType({ id: 'lt-pat', name: 'Paternity leave', eligibleSex: 'MALE' }) as never);
    await expect(
      hrService.applyLeave(ctx, { staffId: null, leaveTypeId: 'lt-pat', fromDate: '2026-12-10', toDate: '2026-12-11', halfDay: false, reason: null }),
    ).rejects.toMatchObject({ code: 'LEAVE_TYPE_NOT_ELIGIBLE' });
  });

  it('lists only the leave types that fit the person, and everything for an approver', async () => {
    vi.mocked(repo.listLeaveTypes).mockResolvedValue([leaveType(), leaveType({ id: 'lt-pat', eligibleSex: 'MALE' }), leaveType({ id: 'lt-mat', eligibleSex: 'FEMALE' })] as never);
    const mine = await hrService.listLeaveTypes(makeCtx(['hr.leave.apply']));
    expect(mine.data.map((t) => t.id)).toEqual(['lt-1', 'lt-mat']);
    const all = await hrService.listLeaveTypes(makeCtx(['hr.leave.approve']));
    expect(all.data).toHaveLength(3);
    vi.mocked(repo.listLeaveTypes).mockResolvedValue([leaveType()] as never);
  });

  it('applies for own leave as PENDING', async () => {
    const result = await hrService.applyLeave(ctx, { staffId: null, leaveTypeId: 'lt-1', fromDate: '2026-12-10', toDate: '2026-12-11', halfDay: false, reason: null });
    expect(vi.mocked(repo.createLeave).mock.calls[0]![0]).toMatchObject({ staffId: 'staff-me', days: 2 });
    expect(result.status).toBe('PENDING');
  });

  it('refuses applying for someone else without hr.leave.approve', async () => {
    await expect(
      hrService.applyLeave(makeCtx(['hr.leave.apply']), { staffId: 'staff-other', leaveTypeId: 'lt-1', fromDate: '2026-12-10', toDate: '2026-12-10', halfDay: false, reason: null }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('refuses overlapping applications', async () => {
    vi.mocked(repo.activeLeaveBetween).mockResolvedValueOnce([leave()] as never);
    await expect(
      hrService.applyLeave(ctx, { staffId: null, leaveTypeId: 'lt-1', fromDate: '2026-12-10', toDate: '2026-12-10', halfDay: false, reason: null }),
    ).rejects.toMatchObject({ code: 'LEAVE_OVERLAP' });
  });

  it('the applicant cannot approve their own leave', async () => {
    vi.mocked(repo.findLeave).mockResolvedValueOnce(leave({ staffId: 'staff-me' }) as never);
    await expect(hrService.decideLeave(ctx, 'leave-1', 1, 'APPROVED', null)).rejects.toMatchObject({ code: 'SELF_APPROVAL' });
  });

  it('approves someone else\'s pending leave', async () => {
    const result = await hrService.decideLeave(ctx, 'leave-1', 1, 'APPROVED', null);
    expect(vi.mocked(repo.updateLeave).mock.calls[0]![1]).toMatchObject({ status: 'APPROVED', decidedBy: ctx.user.id });
    expect(result.status).toBe('APPROVED');
  });

  it('puts approved full-day leave on the staff calendar, so the doctor cannot be booked', async () => {
    const { staffService } = await import('../staff/index.ts');
    vi.mocked(staffService.addLeaveFromHr).mockClear();
    await hrService.decideLeave(ctx, 'leave-1', 1, 'APPROVED', null);
    expect(vi.mocked(staffService.addLeaveFromHr).mock.calls[0]![1]).toMatchObject({ hrLeaveId: 'leave-1', staffId: 'staff-other', startDate: '2026-12-10', endDate: '2026-12-11' });
  });

  it('does not block the day for a rejected or half-day leave', async () => {
    const { staffService } = await import('../staff/index.ts');
    vi.mocked(staffService.addLeaveFromHr).mockClear();
    await hrService.decideLeave(ctx, 'leave-1', 1, 'REJECTED', null);
    vi.mocked(repo.findLeave).mockResolvedValueOnce(leave({ halfDay: true }) as never);
    await hrService.decideLeave(ctx, 'leave-1', 1, 'APPROVED', null);
    expect(staffService.addLeaveFromHr).not.toHaveBeenCalled();
  });

  it('frees the calendar when approved leave is cancelled', async () => {
    const { staffService } = await import('../staff/index.ts');
    vi.mocked(repo.findLeave).mockResolvedValueOnce(leave({ status: 'APPROVED', staffId: 'staff-me' }) as never);
    await hrService.cancelLeave(ctx, 'leave-1', 1);
    expect(staffService.cancelLeaveFromHr).toHaveBeenCalledWith(ctx, 'leave-1', expect.anything());
  });

  it('refuses deciding a leave that is not pending', async () => {
    vi.mocked(repo.findLeave).mockResolvedValueOnce(leave({ status: 'CANCELLED' }) as never);
    await expect(hrService.decideLeave(ctx, 'leave-1', 1, 'REJECTED', null)).rejects.toMatchObject({ code: 'LEAVE_NOT_PENDING' });
  });
});

describe('payroll', () => {
  const structure = { basicMinor: 3_000_000, pfRateBp: 1200, esiRateBp: 75, allowances: [{ name: 'HRA', amountMinor: 1_200_000 }], deductions: [{ name: 'Canteen', amountMinor: 50_000 }] };

  it('pays the full month with no absences', () => {
    const p = computePayslip(structure, 30, 0, 0);
    expect(p.grossMinor).toBe(4_200_000);
    expect(p.deductions).toEqual([
      { name: 'Provident fund', amountMinor: 360_000 },
      { name: 'ESI', amountMinor: 31_500 },
      { name: 'Canteen', amountMinor: 50_000 },
    ]);
    expect(p.netMinor).toBe(4_200_000 - 441_500);
  });

  it('prorates by absences and unpaid leave, including half days', () => {
    const p = computePayslip(structure, 30, 2, 1.5);
    expect(p.payableDays).toBe(26.5);
    expect(p.earnings[0]).toEqual({ name: 'Basic', amountMinor: Math.round((3_000_000 * 265) / 300) });
    expect(Number.isInteger(p.netMinor)).toBe(true);
  });

  it('a finalised run cannot be recomputed', async () => {
    vi.mocked(repo.findRun).mockResolvedValueOnce({ id: 'run-1', status: 'FINALISED', version: 2, payslips: [] } as never);
    await expect(hrService.recomputeRun(ctx, 'run-1', 2)).rejects.toMatchObject({ code: 'RUN_LOCKED' });
  });

  it('refuses a stale version', async () => {
    vi.mocked(repo.findRun).mockResolvedValueOnce({ id: 'run-1', status: 'DRAFT', version: 3, payslips: [] } as never);
    await expect(hrService.finaliseRun(ctx, 'run-1', 2)).rejects.toMatchObject({ code: 'STALE_RECORD' });
  });

  it('refuses finalising a run with no payslips', async () => {
    vi.mocked(repo.findRun).mockResolvedValueOnce({ id: 'run-1', status: 'DRAFT', version: 1, payslips: [] } as never);
    await expect(hrService.finaliseRun(ctx, 'run-1', 1)).rejects.toMatchObject({ code: 'RUN_EMPTY' });
  });
});

describe('dayStatus', () => {
  const at = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 3, h, m));
  const base = { leave: null, rostered: true, past: true };

  it('is present for a full day of work, and while still checked in', () => {
    expect(dayStatus({ ...base, mark: { checkInAt: at(3), checkOutAt: at(11) } })).toBe('PRESENT');
    expect(dayStatus({ ...base, mark: { checkInAt: at(3), checkOutAt: null } })).toBe('PRESENT');
  });

  it('is a half day when checked out before 4.5 hours, or on approved half-day leave', () => {
    expect(dayStatus({ ...base, mark: { checkInAt: at(3), checkOutAt: at(7) } })).toBe('HALF_DAY');
    expect(dayStatus({ ...base, mark: { checkInAt: at(3), checkOutAt: at(11) }, leave: { halfDay: true } })).toBe('HALF_DAY');
    expect(dayStatus({ ...base, mark: null, leave: { halfDay: true } })).toBe('HALF_DAY');
  });

  it('is leave, absent or off without a check-in', () => {
    expect(dayStatus({ ...base, mark: null, leave: { halfDay: false } })).toBe('LEAVE');
    expect(dayStatus({ ...base, mark: null })).toBe('ABSENT');
    expect(dayStatus({ ...base, mark: null, past: false })).toBe('OFF');
    expect(dayStatus({ ...base, mark: null, rostered: false })).toBe('OFF');
  });
});

describe('presenceOn', () => {
  it('maps open check-ins to PRESENT and closed ones to LEFT, in one query', async () => {
    vi.mocked(repo.attendanceBetween).mockResolvedValueOnce([
      attendanceRow({ staffId: 'doc-in' }),
      attendanceRow({ staffId: 'doc-out', checkOutAt: new Date('2026-12-06T10:00:00Z') }),
    ] as never);
    const presence = await hrService.presenceOn(ctx, ['doc-in', 'doc-out', 'doc-none', 'doc-in'], '2026-12-06');
    expect(repo.attendanceBetween).toHaveBeenCalledTimes(1);
    expect(repo.attendanceBetween).toHaveBeenCalledWith(ctx.user.branchId, ['doc-in', 'doc-out', 'doc-none'], new Date('2026-12-06T00:00:00Z'), new Date('2026-12-06T00:00:00Z'));
    expect(Object.fromEntries(presence)).toEqual({ 'doc-in': 'PRESENT', 'doc-out': 'LEFT' });
  });

  it('asks nothing for no staff', async () => {
    expect((await hrService.presenceOn(ctx, [], '2026-12-06')).size).toBe(0);
    expect(repo.attendanceBetween).not.toHaveBeenCalled();
  });
});

describe('attendance', () => {
  afterEach(() => vi.useRealTimers());

  it('files a check-in near midnight IST under the hospital-local day, not the UTC day', async () => {
    // 00:20 IST on 7 Dec is still 6 Dec in UTC.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-06T18:50:00Z'));
    const result = await hrService.selfIn(ctx, here);
    expect(vi.mocked(repo.findAttendance).mock.calls[0]![1]).toEqual(new Date('2026-12-07T00:00:00Z'));
    expect(vi.mocked(repo.createAttendance).mock.calls[0]![0]).toMatchObject({ staffId: 'staff-me', workDate: new Date('2026-12-07T00:00:00Z'), source: 'SELF' });
    expect(result.workDate).toBe('2026-12-07');
  });

  it('refuses a second check-in on the same day, saying when the first was', async () => {
    vi.mocked(repo.findAttendance).mockResolvedValueOnce(attendanceRow() as never);
    await expect(hrService.selfIn(ctx, here)).rejects.toMatchObject({ code: 'ALREADY_CHECKED_IN', message: 'Already checked in today at 09:41.' });
    expect(repo.createAttendance).not.toHaveBeenCalled();
  });

  it('refuses checking out without a check-in', async () => {
    await expect(hrService.selfOut(ctx, here)).rejects.toMatchObject({ code: 'NOT_CHECKED_IN' });
    expect(repo.updateAttendance).not.toHaveBeenCalled();
  });

  it('refuses a second check-out once the day is closed', async () => {
    vi.mocked(repo.findAttendance).mockResolvedValueOnce(attendanceRow({ checkOutAt: new Date('2026-12-06T12:35:00Z') }) as never);
    await expect(hrService.selfOut(ctx, here)).rejects.toMatchObject({ code: 'ALREADY_CHECKED_OUT', message: 'Already checked out today at 18:05.' });
  });

  it('refuses a check-out before the check-in', async () => {
    vi.mocked(repo.findOpenAttendance).mockResolvedValueOnce(attendanceRow() as never);
    await expect(
      hrService.markOut(ctx, { staffId: 'staff-me', at: new Date('2026-12-06T04:00:00Z'), note: null }),
    ).rejects.toMatchObject({ code: 'INVALID_TIME' });
  });

  it('closes an open night-shift check-in the next morning, pinned to its version', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-07T03:00:00Z')); // 08:30 IST
    vi.mocked(repo.findOpenAttendance).mockResolvedValueOnce(attendanceRow({ checkInAt: new Date('2026-12-06T14:30:00Z'), version: 4 }) as never);
    const result = await hrService.selfOut(ctx, here);
    expect(vi.mocked(repo.findOpenAttendance).mock.calls[0]![1]).toEqual(new Date('2026-12-06T00:00:00Z'));
    expect(vi.mocked(repo.updateAttendance).mock.calls[0]![3]).toBe(4);
    expect(result.checkOutAt).toEqual(new Date('2026-12-07T03:00:00Z'));
  });

  it('does not close a check-in left open for days', async () => {
    vi.mocked(repo.findOpenAttendance).mockResolvedValueOnce(attendanceRow({ checkInAt: new Date('2026-12-04T04:00:00Z') }) as never);
    await expect(hrService.markOut(ctx, { staffId: 'staff-me', at: new Date('2026-12-06T05:00:00Z'), note: null })).rejects.toMatchObject({ code: 'NOT_CHECKED_IN' });
  });
});

describe('GPS-checked self attendance', () => {
  it('checks in from inside the hospital and keeps where it was done from', async () => {
    const result = await hrService.selfIn(ctx, here);
    const data = vi.mocked(repo.createAttendance).mock.calls[0]![0];
    expect(data).toMatchObject({ checkInLatitude: 28.6319, checkInLongitude: 77.2168, checkInAccuracyMeters: 20, checkInIp: '127.0.0.1', checkInUserAgent: 'vitest' });
    expect(data.checkInDistanceMeters).toBeGreaterThan(30);
    expect(data.checkInDistanceMeters).toBeLessThan(60);
    expect(result.checkInLocation).toMatchObject({ latitude: 28.6319, accuracyMeters: 20, ip: '127.0.0.1' });
    expect(result.checkOutLocation).toBeNull();
    expect(auditService.record).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ summary: expect.stringMatching(/\(self, GPS, \d+ m from hospital\)$/) }),
      expect.anything(),
    );
  });

  it('refuses a check-in from outside the geofence, saying how far away', async () => {
    // India Gate, about 2.3 km away.
    await expect(hrService.selfIn(ctx, { ...here, latitude: 28.6129, longitude: 77.2295 })).rejects.toMatchObject({
      code: 'OUTSIDE_HOSPITAL',
      message: expect.stringMatching(/^You are \d+\.\d km from the hospital\. Check in from inside the hospital\.$/),
    });
    expect(repo.createAttendance).not.toHaveBeenCalled();
  });

  it('refuses a check-out from outside the geofence', async () => {
    vi.mocked(repo.findOpenAttendance).mockResolvedValueOnce(attendanceRow() as never);
    await expect(hrService.selfOut(ctx, { ...here, latitude: 28.6129, longitude: 77.2295 })).rejects.toMatchObject({ code: 'OUTSIDE_HOSPITAL', message: expect.stringContaining('Check out from inside') });
    expect(repo.updateAttendance).not.toHaveBeenCalled();
  });

  it('refuses a fix too imprecise to tell inside from outside', async () => {
    await expect(hrService.selfIn(ctx, { ...here, accuracyMeters: 1500 })).rejects.toMatchObject({ code: 'LOCATION_TOO_INACCURATE' });
    expect(repo.createAttendance).not.toHaveBeenCalled();
  });

  it('refuses self check-in until the hospital location is set', async () => {
    vi.mocked(settingsService.getHospitalLocation).mockResolvedValueOnce({ latitude: null, longitude: null, geofenceRadiusMeters: 300 });
    await expect(hrService.selfIn(ctx, here)).rejects.toMatchObject({ code: 'HOSPITAL_LOCATION_NOT_SET' });
    expect(repo.createAttendance).not.toHaveBeenCalled();
  });

  it('stores the check-out position on the open row', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-06T12:00:00Z'));
    vi.mocked(repo.findOpenAttendance).mockResolvedValueOnce(attendanceRow() as never);
    await hrService.selfOut(ctx, here);
    expect(vi.mocked(repo.updateAttendance).mock.calls[0]![1]).toMatchObject({ checkOutLatitude: 28.6319, checkOutAccuracyMeters: 20, checkOutIp: '127.0.0.1' });
    vi.useRealTimers();
  });

  it('HR-marked times carry no location', async () => {
    await hrService.markIn(ctx, { staffId: 'staff-me', at: null, note: null });
    const data = vi.mocked(repo.createAttendance).mock.calls[0]![0];
    expect(data.checkInLatitude).toBeUndefined();
    expect(settingsService.getHospitalLocation).not.toHaveBeenCalled();
  });
});

describe('attendance corrections (on duty / missed punch)', () => {
  const request = { workDate: '2026-12-04', kind: 'ON_DUTY' as const, checkInTime: '09:00', checkOutTime: '17:30', reason: 'Health camp at Narela' };
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it('turns local times into UTC, and a check-out before the check-in into the next morning', () => {
    expect(correctionTimes('Asia/Kolkata', '2026-12-04', '09:00', '17:30')).toEqual({ checkInAt: new Date('2026-12-04T03:30:00Z'), checkOutAt: new Date('2026-12-04T12:00:00Z') });
    expect(correctionTimes('Asia/Kolkata', '2026-12-04', '20:00', '08:00').checkOutAt).toEqual(new Date('2026-12-05T02:30:00Z'));
  });

  it('files a pending request for your own day, audited', async () => {
    const result = await hrService.requestCorrection(ctx, request);
    expect(vi.mocked(repo.createCorrection).mock.calls[0]![0]).toMatchObject({ staffId: 'staff-me', kind: 'ON_DUTY', workDate: new Date('2026-12-04T00:00:00Z'), checkInAt: new Date('2026-12-04T03:30:00Z'), requestedBy: ctx.user.id });
    expect(repo.lockStaffDay).toHaveBeenCalledWith('staff-me', '2026-12-04', expect.anything());
    expect(result.status).toBe('PENDING');
    expect(auditService.record).toHaveBeenCalledWith(ctx, expect.objectContaining({ entity: 'hr_attendance_correction', action: 'create' }), expect.anything());
  });

  it('refuses a future day and a day more than 30 days ago', async () => {
    await expect(hrService.requestCorrection(ctx, { ...request, workDate: '2026-12-07' })).rejects.toMatchObject({ code: 'DATE_OUT_OF_RANGE' });
    await expect(hrService.requestCorrection(ctx, { ...request, workDate: '2026-11-05' })).rejects.toMatchObject({ code: 'DATE_OUT_OF_RANGE' });
    expect(repo.createCorrection).not.toHaveBeenCalled();
  });

  it('refuses a check-out still to come today', async () => {
    // NOW is 11:30 IST.
    await expect(hrService.requestCorrection(ctx, { ...request, workDate: '2026-12-06' })).rejects.toMatchObject({ code: 'FUTURE_TIME' });
  });

  it('refuses a second pending request for the same day', async () => {
    vi.mocked(repo.findPendingCorrection).mockResolvedValueOnce(correction() as never);
    await expect(hrService.requestCorrection(ctx, request)).rejects.toMatchObject({ code: 'CORRECTION_PENDING' });
    expect(repo.createCorrection).not.toHaveBeenCalled();
  });

  it('refuses a day of approved full-day leave', async () => {
    vi.mocked(repo.activeLeaveBetween).mockResolvedValueOnce([leave({ status: 'APPROVED' })] as never);
    await expect(hrService.requestCorrection(ctx, request)).rejects.toMatchObject({ code: 'LEAVE_ON_DAY' });
  });

  it('approval creates the day\'s attendance, REGULARISED and linked, in the same transaction', async () => {
    const result = await hrService.decideCorrection(ctx, 'corr-1', 1, 'APPROVED', 'OK');
    expect(vi.mocked(repo.createAttendance).mock.calls[0]).toEqual([
      expect.objectContaining({ staffId: 'staff-other', workDate: new Date('2026-12-04T00:00:00Z'), checkInAt: new Date('2026-12-04T03:30:00Z'), checkOutAt: new Date('2026-12-04T12:00:00Z'), source: 'REGULARISED', correctionId: 'corr-1' }),
      expect.anything(),
    ]);
    expect(vi.mocked(repo.updateCorrection).mock.calls[0]![1]).toMatchObject({ status: 'APPROVED', attendanceId: 'att-1', decisionNote: 'OK' });
    expect(result.status).toBe('APPROVED');
    expect(auditService.record).toHaveBeenCalledWith(ctx, expect.objectContaining({ entity: 'hr_attendance', action: 'create' }), expect.anything());
  });

  it('approval replaces the times of an existing row, pinned to its version', async () => {
    vi.mocked(repo.findAttendance).mockResolvedValueOnce(attendanceRow({ staffId: 'staff-other', version: 3 }) as never);
    await hrService.decideCorrection(ctx, 'corr-1', 1, 'APPROVED', null);
    expect(repo.createAttendance).not.toHaveBeenCalled();
    const [, data, , version] = vi.mocked(repo.updateAttendance).mock.calls[0]!;
    expect(data).toMatchObject({ source: 'REGULARISED', correctionId: 'corr-1', checkOutAt: new Date('2026-12-04T12:00:00Z') });
    expect(version).toBe(3);
  });

  it('rejection changes no attendance', async () => {
    const result = await hrService.decideCorrection(ctx, 'corr-1', 1, 'REJECTED', 'You were on the roster here');
    expect(repo.createAttendance).not.toHaveBeenCalled();
    expect(repo.updateAttendance).not.toHaveBeenCalled();
    expect(result.status).toBe('REJECTED');
  });

  it('nobody decides their own request', async () => {
    vi.mocked(repo.findCorrection).mockResolvedValueOnce(correction({ staffId: 'staff-me' }) as never);
    await expect(hrService.decideCorrection(ctx, 'corr-1', 1, 'APPROVED', null)).rejects.toMatchObject({ code: 'SELF_APPROVAL' });
    expect(repo.createAttendance).not.toHaveBeenCalled();
  });

  it('refuses deciding a request that is not pending, or with a stale version', async () => {
    vi.mocked(repo.findCorrection).mockResolvedValueOnce(correction({ status: 'CANCELLED' }) as never);
    await expect(hrService.decideCorrection(ctx, 'corr-1', 1, 'APPROVED', null)).rejects.toMatchObject({ code: 'CORRECTION_NOT_PENDING' });
    vi.mocked(repo.findCorrection).mockResolvedValueOnce(correction({ version: 2 }) as never);
    await expect(hrService.decideCorrection(ctx, 'corr-1', 1, 'APPROVED', null)).rejects.toMatchObject({ code: 'STALE_RECORD' });
  });

  it('the requester cancels their own pending request; nobody else can', async () => {
    vi.mocked(repo.findCorrection).mockResolvedValueOnce(correction({ staffId: 'staff-me', requestedBy: ctx.user.id }) as never);
    expect((await hrService.cancelCorrection(ctx, 'corr-1', 1)).status).toBe('CANCELLED');
    await expect(hrService.cancelCorrection(ctx, 'corr-1', 1)).rejects.toMatchObject({ status: 403 });
    vi.mocked(repo.findCorrection).mockResolvedValueOnce(correction({ staffId: 'staff-me', status: 'APPROVED' }) as never);
    await expect(hrService.cancelCorrection(ctx, 'corr-1', 1)).rejects.toMatchObject({ code: 'CORRECTION_NOT_PENDING' });
  });

  it('a regularised full day shows as on duty; a short one is still a half day', () => {
    const at = (h: number) => new Date(Date.UTC(2026, 11, 3, h));
    expect(dayStatus({ mark: { checkInAt: at(3), checkOutAt: at(11), source: 'REGULARISED' }, leave: null, rostered: true, past: true })).toBe('ON_DUTY');
    expect(dayStatus({ mark: { checkInAt: at(3), checkOutAt: at(6), source: 'REGULARISED' }, leave: null, rostered: true, past: true })).toBe('HALF_DAY');
  });
});
