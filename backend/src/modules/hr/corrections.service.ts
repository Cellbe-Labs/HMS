import { auditService } from '../../audit/index.ts';
import { businessRule, forbidden, notFound } from '../../common/errors.ts';
import { assertVersion } from '../../common/optimistic-lock.ts';
import { toPage } from '../../common/pagination.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { todayIn, zonedTime } from '../../common/time-zone.ts';
import { prisma, type Db } from '../../database/client.ts';
import type { HrAttendanceCorrection } from '../../database/generated/client.ts';
import { usersService } from '../auth/index.ts';
import { staffService } from '../staff/index.ts';
import { addDays, dayDate, isoDay, ownStaffId, scope, stamp, timezone } from './hr.shared.ts';
import { hrRepository as repo } from './hr.repository.ts';
import { CORRECTION_MAX_DAYS_BACK, type ListCorrectionsQuery, type RequestCorrectionInput } from './hr.schemas.ts';

// On-duty and missed-punch requests (regularisation). A staff member whose check-in did not record
// (GPS failed, forgot) or who was out on hospital work (camp, training, home visit) asks for the
// day to be filled in; someone with hr.attendance.manage, never the requester, approves it, and
// approval writes the times to that day's attendance, marked REGULARISED, in the same transaction.

const KIND_LABEL = { ON_DUTY: 'on duty', MISSED_PUNCH: 'missed check-in/out' } as const;

async function present(ctx: AuthedContext, rows: HrAttendanceCorrection[]) {
  const staff = await staffService.names(ctx, rows.map((r) => r.staffId));
  const users = await usersService.names(ctx, rows.flatMap((r) => [r.requestedBy, r.decidedBy]));
  return rows.map((r) => ({
    id: r.id,
    staff: { id: r.staffId, name: staff.get(r.staffId) ?? null },
    workDate: isoDay(r.workDate),
    kind: r.kind,
    checkInAt: r.checkInAt,
    checkOutAt: r.checkOutAt,
    reason: r.reason,
    status: r.status,
    requestedByName: users.get(r.requestedBy) ?? null,
    decidedByName: r.decidedBy ? (users.get(r.decidedBy) ?? null) : null,
    decidedAt: r.decidedAt,
    decisionNote: r.decisionNote,
    attendanceId: r.attendanceId,
    createdAt: r.createdAt,
    version: r.version,
  }));
}

async function correctionOrThrow(ctx: AuthedContext, id: string, db: Db = prisma) {
  const row = await repo.findCorrection(ctx.user.branchId, id, db);
  if (!row) throw notFound('Attendance request');
  return row;
}

// The UTC instants of a local day's check-in and check-out; a check-out at or before the
// check-in is the next morning (night shift).
export function correctionTimes(tz: string, workDate: string, checkInTime: string, checkOutTime: string) {
  const checkInAt = zonedTime(tz, workDate, checkInTime);
  const checkOutAt = zonedTime(tz, checkOutTime <= checkInTime ? addDays(workDate, 1) : workDate, checkOutTime);
  return { checkInAt, checkOutAt };
}

export const correctionsService = {
  async requestCorrection(ctx: AuthedContext, input: RequestCorrectionInput) {
    const staffId = await ownStaffId(ctx);
    const tz = await timezone(ctx);
    const today = todayIn(tz);
    const earliest = addDays(today, -CORRECTION_MAX_DAYS_BACK);
    if (input.workDate > today || input.workDate < earliest) {
      throw businessRule('DATE_OUT_OF_RANGE', `Choose a day from the last ${CORRECTION_MAX_DAYS_BACK} days, up to today.`, { earliest, latest: today });
    }
    const { checkInAt, checkOutAt } = correctionTimes(tz, input.workDate, input.checkInTime, input.checkOutTime);
    if (checkOutAt.getTime() > Date.now() + 5 * 60_000) throw businessRule('FUTURE_TIME', 'The check-out time is still to come. Ask once the day is over.');
    const row = await prisma.$transaction(async (tx) => {
      await repo.lockStaffDay(staffId, input.workDate, tx);
      if (await repo.findPendingCorrection(staffId, dayDate(input.workDate), tx)) {
        throw businessRule('CORRECTION_PENDING', 'You already have a request waiting for this day. Cancel it first to change it.');
      }
      const leave = await repo.activeLeaveBetween(ctx.user.branchId, [staffId], dayDate(input.workDate), dayDate(input.workDate), tx);
      if (leave.some((l) => l.status === 'APPROVED' && !l.halfDay)) {
        throw businessRule('LEAVE_ON_DAY', 'You are on approved leave that day. Cancel the leave first.');
      }
      const created = await repo.createCorrection(
        { ...scope(ctx), ...stamp(ctx), staffId, workDate: dayDate(input.workDate), kind: input.kind, checkInAt, checkOutAt, reason: input.reason, requestedBy: ctx.user.id },
        tx,
      );
      await auditService.record(
        ctx,
        { action: 'create', entity: 'hr_attendance_correction', entityId: created.id, summary: `Asked for ${input.workDate} to be marked ${KIND_LABEL[input.kind]} (${input.checkInTime}–${input.checkOutTime})` },
        tx,
      );
      return created;
    });
    return (await present(ctx, [row]))[0]!;
  },

  async listCorrections(ctx: AuthedContext, query: ListCorrectionsQuery) {
    const { rows, total } = await repo.listCorrections(ctx.user.branchId, query);
    return toPage(await present(ctx, rows), total, query);
  },

  async listOwnCorrections(ctx: AuthedContext, query: { page: number; pageSize: number }) {
    const staffId = await ownStaffId(ctx);
    const { rows, total } = await repo.listCorrections(ctx.user.branchId, { ...query, staffId, status: undefined } as ListCorrectionsQuery);
    return toPage(await present(ctx, rows), total, query);
  },

  // Approval fills in the day: the attendance row is created, or its times replaced, in the same
  // transaction, with source REGULARISED and a link back to the request. Rejection changes nothing.
  async decideCorrection(ctx: AuthedContext, id: string, version: number, decision: 'APPROVED' | 'REJECTED', note: string | null) {
    const own = await ownStaffId(ctx).catch(() => null);
    const row = await prisma.$transaction(async (tx) => {
      const before = await correctionOrThrow(ctx, id, tx);
      assertVersion('attendance request', before, version);
      if (before.status !== 'PENDING') throw businessRule('CORRECTION_NOT_PENDING', 'This request has already been decided or cancelled.');
      if (before.staffId === own || before.requestedBy === ctx.user.id) throw businessRule('SELF_APPROVAL', 'Someone else must decide your own attendance request.');
      const day = isoDay(before.workDate);
      await repo.lockStaffDay(before.staffId, day, tx);
      let attendanceId: string | null = null;
      if (decision === 'APPROVED') {
        const existing = await repo.findAttendance(before.staffId, before.workDate, tx);
        const times = { checkInAt: before.checkInAt, checkOutAt: before.checkOutAt, source: 'REGULARISED' as const, correctionId: before.id };
        if (existing) {
          const updated = await repo.updateAttendance(existing.id, { ...times, updatedBy: ctx.user.id }, tx, existing.version);
          attendanceId = updated.id;
          await auditService.record(ctx, { action: 'update', entity: 'hr_attendance', entityId: updated.id, summary: `Times for ${day} set by an approved ${KIND_LABEL[before.kind]} request` }, tx);
        } else {
          const created = await repo.createAttendance({ ...scope(ctx), ...stamp(ctx), staffId: before.staffId, workDate: before.workDate, ...times, note: null }, tx);
          attendanceId = created.id;
          await auditService.record(ctx, { action: 'create', entity: 'hr_attendance', entityId: created.id, summary: `Attendance for ${day} filled in by an approved ${KIND_LABEL[before.kind]} request` }, tx);
        }
      }
      const after = await repo.updateCorrection(id, { status: decision, decidedBy: ctx.user.id, decidedAt: new Date(), decisionNote: note, attendanceId, updatedBy: ctx.user.id }, version, tx);
      await auditService.record(
        ctx,
        { action: 'update', entity: 'hr_attendance_correction', entityId: id, summary: `${decision === 'APPROVED' ? 'Approved' : 'Rejected'} ${KIND_LABEL[before.kind]} request for ${day}` },
        tx,
      );
      return after;
    });
    return (await present(ctx, [row]))[0]!;
  },

  // Only the requester cancels, and only while pending.
  async cancelCorrection(ctx: AuthedContext, id: string, version: number) {
    const own = await ownStaffId(ctx).catch(() => null);
    const row = await prisma.$transaction(async (tx) => {
      const before = await correctionOrThrow(ctx, id, tx);
      assertVersion('attendance request', before, version);
      if (before.staffId !== own && before.requestedBy !== ctx.user.id) throw forbidden('You can cancel your own requests only.');
      if (before.status !== 'PENDING') throw businessRule('CORRECTION_NOT_PENDING', 'Only a pending request can be cancelled.');
      const after = await repo.updateCorrection(id, { status: 'CANCELLED', updatedBy: ctx.user.id }, version, tx);
      await auditService.record(ctx, { action: 'update', entity: 'hr_attendance_correction', entityId: id, summary: `Cancelled ${KIND_LABEL[before.kind]} request for ${isoDay(before.workDate)}` }, tx);
      return after;
    });
    return (await present(ctx, [row]))[0]!;
  },
};
