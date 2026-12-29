import { auditService } from '../../audit/index.ts';
import { businessRule } from '../../common/errors.ts';
import { distanceMeters, formatDistance } from '../../common/geo.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { localParts, todayIn } from '../../common/time-zone.ts';
import { prisma, Prisma } from '../../database/client.ts';
import type { HrAttendance } from '../../database/generated/client.ts';
import { settingsService } from '../settings/index.ts';
import { staffService } from '../staff/index.ts';
import { addDays, dayDate, daysInMonth, isoDay, monthRange, ownStaffId, parseMonth, scope, stamp, staffNameOrThrow, timezone } from './hr.shared.ts';
import { hrRepository as repo } from './hr.repository.ts';
import type { MarkAttendanceInput, MarkSelfInput } from './hr.schemas.ts';

const location = (lat: number | null, lng: number | null, accuracy: number | null, distance: number | null, ip: string | null, userAgent: string | null) =>
  lat != null && lng != null ? { latitude: lat, longitude: lng, accuracyMeters: accuracy, distanceMeters: distance, ip, userAgent } : null;

const toAttendance = (a: HrAttendance) => ({
  id: a.id,
  staffId: a.staffId,
  workDate: isoDay(a.workDate),
  checkInAt: a.checkInAt,
  checkOutAt: a.checkOutAt,
  source: a.source,
  note: a.note,
  correctionId: a.correctionId,
  // Where a self check-in / check-out was done from. Null for HR-marked times.
  checkInLocation: location(a.checkInLatitude, a.checkInLongitude, a.checkInAccuracyMeters, a.checkInDistanceMeters, a.checkInIp, a.checkInUserAgent),
  checkOutLocation: location(a.checkOutLatitude, a.checkOutLongitude, a.checkOutAccuracyMeters, a.checkOutDistanceMeters, a.checkOutIp, a.checkOutUserAgent),
  version: a.version,
});

// A GPS fix less precise than this cannot tell inside the hospital from the street outside.
export const MAX_GPS_ACCURACY_METERS = 200;

// Where a self check-in / check-out was done from, already checked against the hospital geofence.
interface Fix {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  distanceMeters: number;
  ip: string | null;
  userAgent: string | null;
}

async function locate(ctx: AuthedContext, input: MarkSelfInput, action: 'in' | 'out'): Promise<Fix> {
  const hospital = await settingsService.getHospitalLocation(ctx.user.hospitalId);
  if (hospital.latitude === null || hospital.longitude === null) {
    throw businessRule('HOSPITAL_LOCATION_NOT_SET', "Ask an admin to set the hospital's location in Hospital profile.");
  }
  if (input.accuracyMeters > MAX_GPS_ACCURACY_METERS) {
    throw businessRule(
      'LOCATION_TOO_INACCURATE',
      `Your location is only accurate to ${formatDistance(input.accuracyMeters)}. Turn on GPS or move near a window, then try again.`,
      { accuracyMeters: input.accuracyMeters, maxAccuracyMeters: MAX_GPS_ACCURACY_METERS },
    );
  }
  const distance = Math.round(distanceMeters(input, { latitude: hospital.latitude, longitude: hospital.longitude }));
  if (distance > hospital.geofenceRadiusMeters) {
    throw businessRule(
      'OUTSIDE_HOSPITAL',
      `You are ${formatDistance(distance)} from the hospital. Check ${action} from inside the hospital.`,
      { distanceMeters: distance, radiusMeters: hospital.geofenceRadiusMeters },
    );
  }
  return { latitude: input.latitude, longitude: input.longitude, accuracyMeters: input.accuracyMeters, distanceMeters: distance, ip: ctx.ip, userAgent: ctx.userAgent };
}

// The audit summary says how it was done; never the raw position.
const how = (source: 'SELF' | 'HR', fix: Fix | null) =>
  fix ? ` (self, GPS, ${formatDistance(fix.distanceMeters)} from hospital)` : source === 'SELF' ? ' (self)' : '';

export interface AttendanceTodayResponse {
  state: 'none' | 'open' | 'done';
  checkInAt: Date | null;
  checkOutAt: Date | null;
}

// Under this many hours between check-in and check-out counts as a half day.
export const HALF_DAY_MINUTES = 4.5 * 60;
// A 24-hour duty plus a late check-out; an open check-in older than this was a forgotten check-out.
export const MAX_SHIFT_MINUTES = 26 * 60;

// One day's status for the attendance calendar. Approved half-day leave, or checking out
// before HALF_DAY_MINUTES of work, is a half day. A day still open (no check-out) is present.
// A full day filled in by an approved on-duty / missed-punch request is ON_DUTY (it counts as worked).
export function dayStatus(input: {
  mark: { checkInAt: Date; checkOutAt: Date | null; source?: string } | null | undefined;
  leave: { halfDay: boolean } | null | undefined;
  rostered: boolean;
  past: boolean;
}): 'PRESENT' | 'ON_DUTY' | 'HALF_DAY' | 'ABSENT' | 'LEAVE' | 'OFF' {
  const { mark, leave, rostered, past } = input;
  if (mark) {
    if (leave?.halfDay) return 'HALF_DAY';
    const worked = mark.checkOutAt ? (mark.checkOutAt.getTime() - mark.checkInAt.getTime()) / 60_000 : null;
    if (worked !== null && worked < HALF_DAY_MINUTES) return 'HALF_DAY';
    return mark.source === 'REGULARISED' ? 'ON_DUTY' : 'PRESENT';
  }
  if (leave) return leave.halfDay ? 'HALF_DAY' : 'LEAVE';
  return rostered && past ? 'ABSENT' : 'OFF';
}

async function monthAttendance(ctx: AuthedContext, staffId: string, value: string) {
  const { year, month } = parseMonth(value);
  const { from, to } = monthRange(year, month);
  const [attendance, roster, leave, corrections] = await Promise.all([
    repo.attendanceBetween(ctx.user.branchId, [staffId], dayDate(from), dayDate(to)),
    repo.rosterDaysBetween(ctx.user.branchId, [staffId], dayDate(from), dayDate(to)),
    repo.activeLeaveBetween(ctx.user.branchId, [staffId], dayDate(from), dayDate(to)),
    repo.activeCorrectionsBetween(ctx.user.branchId, [staffId], dayDate(from), dayDate(to)),
  ]);
  const today = todayIn(await timezone(ctx));
  const days = [];
  const summary = { present: 0, onDuty: 0, halfDay: 0, absent: 0, onLeave: 0, off: 0, totalWorkedMinutes: 0 };
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const mark = attendance.find((a) => isoDay(a.workDate) === d);
    const shifts = roster.filter((r) => isoDay(r.dutyDate) === d).map((r) => r.shift.name);
    const onLeave = leave.find((l) => l.status === 'APPROVED' && isoDay(l.fromDate) <= d && isoDay(l.toDate) >= d);
    const status = dayStatus({ mark, leave: onLeave, rostered: shifts.length > 0, past: d < today });
    // The latest pending or approved request for the day (oldest first, so the last wins).
    const request = corrections.filter((c) => isoDay(c.workDate) === d).at(-1);
    if (status === 'PRESENT') summary.present++;
    else if (status === 'ON_DUTY') summary.onDuty++;
    else if (status === 'HALF_DAY') summary.halfDay++;
    else if (status === 'ABSENT') summary.absent++;
    else if (status === 'LEAVE') summary.onLeave++;
    else summary.off++;
    // Minutes between check-in and check-out; null while still checked in or with no mark.
    const workedMinutes = mark?.checkOutAt ? Math.round((mark.checkOutAt.getTime() - mark.checkInAt.getTime()) / 60_000) : null;
    summary.totalWorkedMinutes += workedMinutes ?? 0;
    days.push({ date: d, status, shifts, workedMinutes, attendance: mark ? toAttendance(mark) : null, leaveType: onLeave ? onLeave.leaveType.name : null,
      correction: request ? { id: request.id, kind: request.kind, status: request.status as 'PENDING' | 'APPROVED' } : null,
    });
  }
  return { staffId, staffName: (await staffService.names(ctx, [staffId])).get(staffId) ?? null, month: value, days, summary };
}

export const attendanceService = {
  // ---- Attendance ------------------------------------------------------------------------------

  async checkIn(ctx: AuthedContext, staffId: string, at: Date | null, note: string | null, source: 'SELF' | 'HR', fix: Fix | null = null) {
    await staffNameOrThrow(ctx, staffId);
    const tz = await timezone(ctx);
    const when = source === 'SELF' || !at ? new Date() : at;
    if (when.getTime() > Date.now() + 5 * 60_000) throw businessRule('FUTURE_TIME', 'The check-in time is in the future.');
    // The work day is the hospital-local date of the check-in, not the UTC date.
    const workDate = localParts(tz, when).day;
    const already = (row: { checkInAt: Date }) =>
      businessRule('ALREADY_CHECKED_IN', `Already checked in today at ${localParts(tz, row.checkInAt).time}.`, { checkInAt: row.checkInAt });
    try {
      return await prisma.$transaction(async (tx) => {
        const existing = await repo.findAttendance(staffId, dayDate(workDate), tx);
        if (existing) throw already(existing);
        const where = fix && {
          checkInLatitude: fix.latitude,
          checkInLongitude: fix.longitude,
          checkInAccuracyMeters: fix.accuracyMeters,
          checkInDistanceMeters: fix.distanceMeters,
          checkInIp: fix.ip,
          checkInUserAgent: fix.userAgent,
        };
        const row = await repo.createAttendance({ ...scope(ctx), ...stamp(ctx), staffId, workDate: dayDate(workDate), checkInAt: when, source, note, ...where }, tx);
        await auditService.record(ctx, { action: 'create', entity: 'hr_attendance', entityId: row.id, summary: `Checked in for ${workDate}${how(source, fix)}` }, tx);
        return toAttendance(row);
      });
    } catch (error) {
      // Two check-ins racing: the unique (staff, day) index refuses the second; say so plainly.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const existing = await repo.findAttendance(staffId, dayDate(workDate));
        throw existing ? already(existing) : businessRule('ALREADY_CHECKED_IN', 'Already checked in today.');
      }
      throw error;
    }
  },

  async checkOut(ctx: AuthedContext, staffId: string, at: Date | null, note: string | null, source: 'SELF' | 'HR', fix: Fix | null = null) {
    await staffNameOrThrow(ctx, staffId);
    const tz = await timezone(ctx);
    const when = source === 'SELF' || !at ? new Date() : at;
    if (when.getTime() > Date.now() + 5 * 60_000) throw businessRule('FUTURE_TIME', 'The check-out time is in the future.');
    const today = localParts(tz, when).day;
    // A night shift checks out the day after it checked in.
    const since = addDays(today, -1);
    return prisma.$transaction(async (tx) => {
      const found = await repo.findOpenAttendance(staffId, dayDate(since), tx);
      // An open check-in more than a shift ago was a forgotten check-out, not this shift.
      const open = found && when.getTime() - found.checkInAt.getTime() <= MAX_SHIFT_MINUTES * 60_000 ? found : null;
      if (!open) {
        const closed = await repo.findAttendance(staffId, dayDate(today), tx);
        if (closed?.checkOutAt) throw businessRule('ALREADY_CHECKED_OUT', `Already checked out today at ${localParts(tz, closed.checkOutAt).time}.`);
        throw businessRule('NOT_CHECKED_IN', 'There is no open check-in to close. Check in first.');
      }
      if (when <= open.checkInAt) throw businessRule('INVALID_TIME', 'The check-out must be after the check-in.');
      // Pinned to the version read: two check-outs racing cannot both close the record.
      const where = fix && {
        checkOutLatitude: fix.latitude,
        checkOutLongitude: fix.longitude,
        checkOutAccuracyMeters: fix.accuracyMeters,
        checkOutDistanceMeters: fix.distanceMeters,
        checkOutIp: fix.ip,
        checkOutUserAgent: fix.userAgent,
      };
      const row = await repo.updateAttendance(open.id, { checkOutAt: when, note: note ?? open.note, updatedBy: ctx.user.id, ...where }, tx, open.version);
      await auditService.record(ctx, { action: 'update', entity: 'hr_attendance', entityId: row.id, summary: `Checked out for ${isoDay(row.workDate)}${how(source, fix)}` }, tx);
      return toAttendance(row);
    });
  },

  async markIn(ctx: AuthedContext, input: MarkAttendanceInput) {
    return this.checkIn(ctx, input.staffId, input.at, input.note, 'HR');
  },

  async markOut(ctx: AuthedContext, input: MarkAttendanceInput) {
    return this.checkOut(ctx, input.staffId, input.at, input.note, 'HR');
  },

  // Self check-in / check-out need a GPS fix inside the hospital geofence. Where it was done from
  // (position, distance, IP, device) is kept on the attendance row, for attendance only.
  async selfIn(ctx: AuthedContext, input: MarkSelfInput) {
    const staffId = await ownStaffId(ctx);
    return this.checkIn(ctx, staffId, null, input.note, 'SELF', await locate(ctx, input, 'in'));
  },

  async selfOut(ctx: AuthedContext, input: MarkSelfInput) {
    const staffId = await ownStaffId(ctx);
    return this.checkOut(ctx, staffId, null, input.note, 'SELF', await locate(ctx, input, 'out'));
  },

  async monthAttendance(ctx: AuthedContext, staffId: string, month: string) {
    await staffNameOrThrow(ctx, staffId);
    return monthAttendance(ctx, staffId, month);
  },

  // For other modules (appointments): who of these staff has checked in on a work day (hospital-local
  // YYYY-MM-DD), and whether they have checked out since. Staff with no check-in are not in the map.
  // One query for all of them. Not audited: it says only whether someone is in the building.
  async presenceOn(ctx: AuthedContext, staffIds: string[], date: string) {
    const presence = new Map<string, 'PRESENT' | 'LEFT'>();
    if (staffIds.length === 0) return presence;
    const rows = await repo.attendanceBetween(ctx.user.branchId, [...new Set(staffIds)], dayDate(date), dayDate(date));
    for (const row of rows) presence.set(row.staffId, row.checkOutAt ? 'LEFT' : 'PRESENT');
    return presence;
  },

  // Today's state for the staff home card, without the month. A login with no staff profile gets
  // null (not an error), so the card simply hides. An open check-in from last night counts as open.
  async selfToday(ctx: AuthedContext): Promise<AttendanceTodayResponse | null> {
    const me = (await staffService.list(ctx, { page: 1, pageSize: 1, userId: ctx.user.id } as Parameters<typeof staffService.list>[1])).data[0];
    if (!me) return null;
    const today = todayIn(await timezone(ctx));
    const rows = await repo.attendanceBetween(ctx.user.branchId, [me.id], dayDate(addDays(today, -1)), dayDate(today));
    const todays = rows.find((a) => isoDay(a.workDate) === today);
    const last = rows.find((a) => isoDay(a.workDate) === addDays(today, -1));
    const open = last && !last.checkOutAt && Date.now() - last.checkInAt.getTime() <= MAX_SHIFT_MINUTES * 60_000 ? last : null;
    const mark = todays ?? open;
    if (!mark) return { state: 'none', checkInAt: null, checkOutAt: null };
    return { state: mark.checkOutAt ? 'done' : 'open', checkInAt: mark.checkInAt, checkOutAt: mark.checkOutAt };
  },

  async selfMonthAttendance(ctx: AuthedContext, month: string) {
    return monthAttendance(ctx, await ownStaffId(ctx), month);
  },
};
