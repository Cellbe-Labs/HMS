import { randomBytes } from 'node:crypto';
import { auditService, diffChanges } from '../../audit/index.ts';
import { env } from '../../config/env.ts';
import { businessRule, forbidden, notFound } from '../../common/errors.ts';
import { toPage } from '../../common/pagination.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { assertVersion, staleRecord } from '../../common/optimistic-lock.ts';
import { localParts, todayIn, zonedTime } from '../../common/time-zone.ts';
import { prisma, type Db } from '../../database/client.ts';
import type { Appointment, OpdSession } from '../../database/generated/client.ts';
import { usersService } from '../auth/index.ts';
import { outboundService } from '../notifications/index.ts';
import { patientsService } from '../patients/index.ts';
import { settingsService } from '../settings/index.ts';
import { hrService } from '../hr/index.ts';
import { billingService } from '../billing/index.ts';
import { staffService } from '../staff/index.ts';
import { appointmentsRepository as repo } from './appointments.repository.ts';
import type { AssignDoctorInput, ChangeStatusInput, CreateAppointmentInput, LinkPatientInput, ListAppointmentsQuery, SummaryQuery, OpdDelayInput, OpdSessionInput, QueueMoveInput, RescheduleInput, VideoLinkInput } from './appointments.schemas.ts';

const stamp = (ctx: AuthedContext) => ({ createdBy: ctx.user.id, updatedBy: ctx.user.id });
// Every row carries its tenant (hospital) and site (branch): see decision 0014.
const scope = (ctx: AuthedContext) => ({ hospitalId: ctx.user.hospitalId, branchId: ctx.user.branchId });
const toDate = (value: string) => new Date(`${value}T00:00:00Z`);
const isoDate = (date: Date) => date.toISOString().slice(0, 10);
export const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

type Status = Appointment['status'];
type DoctorOn = Awaited<ReturnType<typeof staffService.doctorsOn>>[number];
type Session = DoctorOn['sessions'][number];

// ---- Slots -----------------------------------------------------------------------------------

// The slots of a day's sessions: from each session's start, one every slotMinutes, as long as the
// whole slot ends by the session's end. 09:00-10:00 at 15 minutes is 09:00, 09:15, 09:30, 09:45.
export function slotTimes(sessions: Session[]) {
  const slots: { minute: number; time: string; slotMinutes: number; room: string | null }[] = [];
  for (const s of sessions) {
    for (let minute = s.startMinute; minute + s.slotMinutes <= s.endMinute; minute += s.slotMinutes) {
      slots.push({ minute, time: clock(minute), slotMinutes: s.slotMinutes, room: s.room });
    }
  }
  return slots.sort((a, b) => a.minute - b.minute);
}

// Which status may follow which, and who may make the change.
export const TRANSITIONS: Record<Status, Partial<Record<Status, 'appointments.book' | 'appointments.consult'>>> = {
  BOOKED: { CHECKED_IN: 'appointments.book', NO_SHOW: 'appointments.book', CANCELLED: 'appointments.book' },
  CHECKED_IN: { IN_CONSULTATION: 'appointments.consult', BOOKED: 'appointments.book', CANCELLED: 'appointments.book' },
  IN_CONSULTATION: { COMPLETED: 'appointments.consult' },
  COMPLETED: {},
  NO_SHOW: {},
  CANCELLED: {},
};

const STATUS_WORDS: Record<Status, string> = {
  BOOKED: 'booked',
  CHECKED_IN: 'checked in',
  IN_CONSULTATION: 'called in',
  COMPLETED: 'completed',
  NO_SHOW: 'marked as no-show',
  CANCELLED: 'cancelled',
};

// ---- Mapping ---------------------------------------------------------------------------------

type Lookups = {
  patients: Map<string, { id: string | null; mrn: string; fullName: string }>;
  doctors: Map<string, string>;
  users: Map<string, string>;
  timezone: string;
};

function toAppointment(a: Appointment, l: Lookups) {
  return {
    id: a.id,
    // A phone booking has no patient yet: the caller's name stands in, with no id and no MRN.
    patient: a.patientId
      ? (l.patients.get(a.patientId) ?? { id: a.patientId, mrn: '', fullName: 'Unknown patient' })
      : { id: null, mrn: '', fullName: a.guestName ?? 'Caller' },
    isGuest: a.patientId === null,
    guestPhone: a.patientId === null ? a.guestPhone : null,
    queueRank: a.status === 'CHECKED_IN' ? a.queueRank : null,
    doctor: { id: a.doctorId, name: a.doctorId ? (l.doctors.get(a.doctorId) ?? null) : null },
    date: isoDate(a.date),
    time: a.startAt ? localParts(l.timezone, a.startAt).time : null,
    startAt: a.startAt,
    slotMinutes: a.slotMinutes,
    room: a.room,
    kind: a.kind,
    visitType: a.visitType as 'NEW' | 'FOLLOW_UP',
    tokenNumber: a.tokenNumber,
    status: a.status,
    channel: a.channel,
    mode: a.mode,
    videoLink: a.videoLink,
    remindedAt: a.remindedAt,
    reason: a.reason,
    note: a.note,
    cancelReason: a.cancelReason,
    checkedInAt: a.checkedInAt,
    startedAt: a.startedAt,
    completedAt: a.completedAt,
    cancelledAt: a.cancelledAt,
    bookedBy: a.createdBy ? { id: a.createdBy, name: l.users.get(a.createdBy) ?? null } : null,
    createdAt: a.createdAt,
    version: a.version,
  };
}

async function lookups(ctx: AuthedContext, rows: Appointment[]): Promise<Lookups> {
  const [patients, doctors, users, hospital] = await Promise.all([
    patientsService.briefs(ctx, rows.flatMap((r) => (r.patientId ? [r.patientId] : []))),
    staffService.names(ctx, rows.flatMap((r) => (r.doctorId ? [r.doctorId] : []))),
    usersService.names(ctx, rows.map((r) => r.createdBy)),
    settingsService.getHospitalSummary(ctx.user.hospitalId),
  ]);
  return { patients, doctors, users, timezone: hospital.timezone };
}

async function present(ctx: AuthedContext, row: Appointment) {
  return toAppointment(row, await lookups(ctx, [row]));
}

async function timezoneOf(ctx: AuthedContext) {
  return (await settingsService.getHospitalSummary(ctx.user.hospitalId)).timezone;
}

async function doctorOrThrow(ctx: AuthedContext, doctorId: string, date: string, db: Db = prisma) {
  const [doctor] = await staffService.doctorsOn(ctx, date, { doctorId }, db);
  if (!doctor) throw businessRule('INVALID_DOCTOR', 'Choose an active doctor.');
  return doctor;
}

async function appointmentOrThrow(ctx: AuthedContext, id: string, db: Db = prisma) {
  const row = await repo.find(ctx.user.branchId, id, db);
  if (!row) throw notFound('Appointment');
  return row;
}

// The slot a booking asks for, checked against the doctor's day: on duty, a real slot, still
// ahead, and free.
async function claimSlot(ctx: AuthedContext, doctor: DoctorOn, date: string, time: string, timezone: string, excludeId: string | null, db: Db) {
  if (doctor.onLeave) throw businessRule('DOCTOR_ON_LEAVE', `${doctor.fullName} is on leave that day.`);
  const slot = slotTimes(doctor.sessions).find((s) => s.time === time);
  if (!slot) throw businessRule('NOT_A_SLOT', `${time} is not one of ${doctor.fullName}'s slots that day.`);
  const startAt = zonedTime(timezone, date, time);
  if (startAt.getTime() <= Date.now()) throw businessRule('SLOT_IN_PAST', 'That time has already passed. Choose a later slot, or add the patient as a walk-in.');
  const taken = await repo.takenStarts(doctor.id, date, excludeId, db);
  if (taken.has(startAt.getTime())) throw businessRule('SLOT_TAKEN', `${time} has just been booked. Choose another slot.`);
  return { startAt, slotMinutes: slot.slotMinutes, room: slot.room };
}

export type Presence = 'PRESENT' | 'LEFT' | 'NOT_IN_YET' | 'ON_LEAVE';

// Whether a doctor is in today: leave first, then HR check-in and check-out, else not in yet if they
// have a session today. Null for a doctor with no session today who has not checked in.
export function presenceOf(doctor: Pick<DoctorOn, 'onLeave' | 'sessions'>, attendance: 'PRESENT' | 'LEFT' | undefined): Presence | null {
  if (doctor.onLeave) return 'ON_LEAVE';
  if (attendance) return attendance;
  return doctor.sessions.length > 0 ? 'NOT_IN_YET' : null;
}

// Today's presence of these doctors (one HR query), or null on any other date.
async function presenceFor(ctx: AuthedContext, doctors: DoctorOn[], date: string, timezone: string) {
  if (date !== todayIn(timezone)) return null;
  const attendance = await hrService.presenceOn(ctx, doctors.map((d) => d.id), date);
  return new Map(doctors.map((d) => [d.id, presenceOf(d, attendance.get(d.id))]));
}

// The warning a booking for today carries when the doctor has not checked in yet. Never a block.
export const notInYetWarning = (fullName: string) => `${fullName} has not checked in yet today. The booking is made; tell the patient the doctor may start late.`;

// Each doctor's day as the staff module has it, and as the API shows it (with counts and, today, presence).
async function doctorDays(ctx: AuthedContext, date: string, filter: { doctorId?: string; departmentId?: string }) {
  const doctors = await staffService.doctorsOn(ctx, date, filter);
  const [counts, presence, opd] = await Promise.all([
    repo.countsByDoctor(ctx.user.branchId, date, doctors.map((d) => d.id)),
    timezoneOf(ctx).then((tz) => presenceFor(ctx, doctors, date, tz)),
    repo.sessionsOn(ctx.user.branchId, date, doctors.map((d) => d.id)),
  ]);
  const count = (doctorId: string, kind: 'SCHEDULED' | 'WALK_IN') => counts.find((c) => c.doctorId === doctorId && c.kind === kind)?._count._all ?? 0;
  return doctors.map((d) => ({
    doctor: d,
    view: {
      id: d.id,
      fullName: d.fullName,
      specialty: d.specialty,
      department: d.department,
      onLeave: d.onLeave,
      presence: presence?.get(d.id) ?? null,
      sessions: d.sessions.map((s) => ({ start: clock(s.startMinute), end: clock(s.endMinute), slotMinutes: s.slotMinutes, room: s.room })),
      slots: slotTimes(d.sessions).length,
      booked: count(d.id, 'SCHEDULED'),
      walkIns: count(d.id, 'WALK_IN'),
      ...sessionFields(opd.find((s) => s.doctorId === d.id) ?? null),
    },
  }));
}

// ---- The doctor's OPD session today (decision 0025) -----------------------------------------
// One status per doctor and day. No row means NOT_STARTED, version 0.

type SessionStatus = OpdSession['status'];

const SESSION_WORDS: Record<SessionStatus, string> = { NOT_STARTED: 'not started', IN_PROGRESS: 'in progress', PAUSED: 'paused', ENDED: 'ended' };

export function sessionFields(s: OpdSession | null) {
  return {
    sessionStatus: (s?.status ?? 'NOT_STARTED') as SessionStatus,
    sessionStartedAt: s?.startedAt ?? null,
    sessionPausedAt: s?.pausedAt ?? null,
    sessionEndedAt: s?.endedAt ?? null,
    delayMinutes: s?.delayMinutes ?? null,
    delayReason: s?.delayReason ?? null,
    sessionVersion: s?.version ?? 0,
  };
}

const sessionView = (doctorId: string, date: string, s: OpdSession | null) => ({ doctorId, date, ...sessionFields(s) });

const sessionEnded = (fullName: string) =>
  businessRule('SESSION_ENDED', `${fullName} has ended OPD for today. Book another day or another doctor.`);

// Refuses new patients for a doctor whose OPD that day is over. Not started or paused is fine.
async function assertSessionOpen(ctx: AuthedContext, doctorId: string, date: string, fullName: string | null, db: Db) {
  const s = await repo.findSession(ctx.user.branchId, doctorId, date, db);
  if (s?.status === 'ENDED') throw sessionEnded(fullName ?? (await staffService.names(ctx, [doctorId])).get(doctorId) ?? 'The doctor');
}

// The doctor runs their own OPD; the desk (session.manage) can run anyone's.
async function assertMayRun(ctx: AuthedContext, doctorId: string, db: Db) {
  if (ctx.user.permissions.has('appointments.session.manage')) return;
  if (ctx.user.permissions.has('appointments.session.run') && (await staffService.staffIdForUser(ctx, ctx.user.id, db)) === doctorId) return;
  throw forbidden("Only the doctor, or the front desk, can change this doctor's OPD.");
}

const SESSION_AUDIT_FIELDS = ['status', 'startedAt', 'pausedAt', 'endedAt', 'delayMinutes', 'delayReason'] as const;

// Creates the day's row or updates it under the version the caller loaded, and audits the change.
async function saveSession(ctx: AuthedContext, doctorId: string, date: string, before: OpdSession | null, data: Partial<OpdSession>, summary: string, tx: Db) {
  const after = before
    ? await repo.updateSession(before.id, { ...data, updatedBy: ctx.user.id }, tx, before.version)
    : await repo.createSession({ ...scope(ctx), ...stamp(ctx), doctorId, date: toDate(date), ...data }, tx);
  const empty = { status: 'NOT_STARTED', startedAt: null, pausedAt: null, endedAt: null, delayMinutes: null, delayReason: null };
  await auditService.record(
    ctx,
    { action: before ? 'update' : 'create', entity: 'opd_session', entityId: after.id, summary, changes: diffChanges({ ...empty, ...before }, { ...after }, SESSION_AUDIT_FIELDS) },
    tx,
  );
  return after;
}

function assertSessionVersion(before: OpdSession | null, expected: number) {
  const current = before?.version ?? 0;
  if (current !== expected) throw staleRecord('OPD session', current);
}

// ---- Messages to the patient -----------------------------------------------------------------
// Short and free of clinical detail: an SMS can be read by anyone holding the phone.

export type MessageTemplate = 'APPOINTMENT_BOOKED' | 'APPOINTMENT_MOVED' | 'APPOINTMENT_CANCELLED' | 'APPOINTMENT_REMINDER';

const shortDate = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export function appointmentMessage(
  template: MessageTemplate,
  a: { hospitalName: string; firstName: string; doctorName: string; date: string; time: string | null; tokenNumber: number; videoLink: string | null },
) {
  const when = `${shortDate(a.date)}${a.time ? ` at ${a.time}` : ''}`;
  const video = a.videoLink ? ` Join the video call: ${a.videoLink}` : '';
  switch (template) {
    case 'APPOINTMENT_BOOKED':
      return `${a.hospitalName}: Dear ${a.firstName}, your appointment with ${a.doctorName} is on ${when}. Token ${a.tokenNumber}.${video}`;
    case 'APPOINTMENT_MOVED':
      return `${a.hospitalName}: Dear ${a.firstName}, your appointment with ${a.doctorName} has moved to ${when}. Token ${a.tokenNumber}.${video}`;
    case 'APPOINTMENT_CANCELLED':
      return `${a.hospitalName}: Dear ${a.firstName}, your appointment with ${a.doctorName} on ${when} is cancelled. Call us to book again.`;
    case 'APPOINTMENT_REMINDER':
      return `${a.hospitalName}: Reminder, ${a.firstName}: your appointment with ${a.doctorName} is on ${when}. Token ${a.tokenNumber}.${video}`;
  }
}

async function queueAppointmentMessage(ctx: AuthedContext, template: MessageTemplate, row: Appointment, tx: Db) {
  const [found, doctors, hospital] = await Promise.all([
    row.patientId ? patientsService.brief(ctx, row.patientId, tx) : Promise.resolve(null),
    staffService.names(ctx, row.doctorId ? [row.doctorId] : []),
    settingsService.getHospitalSummary(ctx.user.hospitalId),
  ]);
  // A caller without a record is messaged on the number they gave.
  const patient = found ?? { firstName: (row.guestName ?? '').split(/\s+/)[0] || 'there', phone: row.guestPhone, deceasedAt: null };
  if (!patient.phone || patient.deceasedAt) return null;
  const body = appointmentMessage(template, {
    hospitalName: hospital.name,
    firstName: patient.firstName,
    doctorName: (row.doctorId ? doctors.get(row.doctorId) : null) ?? 'the doctor',
    date: isoDate(row.date),
    time: row.startAt ? localParts(hospital.timezone, row.startAt).time : null,
    tokenNumber: row.tokenNumber,
    videoLink: row.mode === 'TELECONSULT' ? row.videoLink : null,
  });
  return outboundService.queue(
    ctx,
    { channel: 'SMS', recipient: patient.phone, template, body, patientId: row.patientId ?? undefined, entityType: 'appointment', entityId: row.id },
    tx,
  );
}

// A room on the public Jitsi server when VIDEO_PROVIDER=jitsi; otherwise staff paste a link.
export function makeVideoLink() {
  if (env.VIDEO_PROVIDER !== 'jitsi') return null;
  return `https://meet.jit.si/hms-${randomBytes(9).toString('base64url')}`;
}

// "Ramesh K.": enough for a waiting patient to know it is them, not enough to identify them.
export function displayName(firstName: string | null | undefined, lastName: string | null | undefined) {
  const first = (firstName ?? '').trim();
  const initial = (lastName ?? '').trim().slice(0, 1).toUpperCase();
  return [first, initial ? `${initial}.` : ''].filter(Boolean).join(' ') || 'Patient';
}

// ---- The waiting line ------------------------------------------------------------------------
// Patients with an appointment go ahead of walk-ins, in the order of their slots; walk-ins follow
// in the order they arrived. The desk can move anyone afterwards (moveInQueue). A new arrival is
// slotted in by the same rule, so a move the desk made is not undone by the next check-in.

async function placeInLine(branchId: string, row: Appointment, db: Db) {
  if (!row.doctorId) throw doctorFirst();
  const line = (await repo.waitingLine(branchId, row.doctorId, isoDate(row.date), db)).filter((a) => a.id !== row.id);
  const mineStart = row.startAt?.getTime() ?? null;
  // Scheduled: before the first walk-in or the first later slot. Walk-in: at the end.
  const at =
    mineStart === null
      ? line.length
      : line.findIndex((a) => a.startAt === null || a.startAt.getTime() > mineStart);
  const position = at === -1 ? line.length : at;
  await repo.setRanks([...line.slice(0, position).map((a) => a.id), row.id, ...line.slice(position).map((a) => a.id)], db);
}

const doctorFirst = () => businessRule('DOCTOR_FIRST', 'Choose the doctor first (Assign doctor), then check the patient in.');
const needsRecord = () => businessRule('REGISTER_FIRST', 'This booking was made by phone. Register the patient first, then check them in.');
// A patient whose death is recorded cannot be booked, linked or checked in.
function assertAlive(patient: { fullName: string; deceasedAt: Date | null }) {
  if (patient.deceasedAt) throw businessRule('PATIENT_DECEASED', `${patient.fullName}'s death is recorded. Appointments cannot be made for them.`);
}

// ---- Service ---------------------------------------------------------------------------------

async function bookWithoutDoctor(ctx: AuthedContext, input: CreateAppointmentInput, guest: { guestName: string | null; guestPhone: string | null }, tx: Db) {
  const created = await repo.create(
    {
      ...scope(ctx),
      ...stamp(ctx),
      patientId: null,
      ...guest,
      doctorId: null,
      date: toDate(input.date),
      kind: 'SCHEDULED',
      visitType: input.visitType,
      // Unassigned bookings share token 0; a real token is given when the doctor is chosen.
      tokenNumber: 0,
      status: 'BOOKED',
      reason: input.reason,
      note: input.note,
      channel: input.channel ?? 'PHONE',
      mode: 'IN_PERSON',
    },
    tx,
  );
  await auditService.record(ctx, { action: 'create', entity: 'appointment', entityId: created.id, summary: `Took a phone booking from ${guest.guestName} (${guest.guestPhone}) for ${input.date}, doctor to be decided` }, tx);
  return created;
}

export interface AppointmentSummaryResponse {
  date: string;
  booked: number;
  checkedIn: number;
  inConsultation: number;
  completed: number;
  noShow: number;
  cancelled: number;
  waiting: number;
  total: number;
}

export const appointmentsService = {
  // Doctors working that day, their sessions and how full they are.
  async doctors(ctx: AuthedContext, date: string, departmentId?: string) {
    return (await doctorDays(ctx, date, { departmentId })).map((d) => d.view);
  },

  // The logged-in doctor's day today, for their own OPD controls. Null when not a doctor on duty.
  async myOpd(ctx: AuthedContext) {
    const doctorId = await staffService.staffIdForUser(ctx, ctx.user.id);
    if (!doctorId) return null;
    const [day] = await doctorDays(ctx, todayIn(await timezoneOf(ctx)), { doctorId });
    if (!day || (day.doctor.sessions.length === 0 && !day.doctor.onLeave)) return null;
    return day.view;
  },

  // Start (or resume), pause or end a doctor's OPD today (decision 0025).
  async changeSession(ctx: AuthedContext, input: OpdSessionInput) {
    const date = todayIn(await timezoneOf(ctx));
    const row = await prisma.$transaction(async (tx) => {
      await assertMayRun(ctx, input.doctorId, tx);
      await repo.lockDoctorDay(input.doctorId, date, tx);
      const doctor = await doctorOrThrow(ctx, input.doctorId, date, tx);
      const before = await repo.findSession(ctx.user.branchId, input.doctorId, date, tx);
      assertSessionVersion(before, input.version);
      const status = before?.status ?? 'NOT_STARTED';
      const now = new Date();
      if (status === 'ENDED') throw businessRule('SESSION_ENDED', `${doctor.fullName}'s OPD has already ended today.`);

      if (input.action === 'START') {
        if (doctor.onLeave) throw businessRule('DOCTOR_ON_LEAVE', `${doctor.fullName} is on leave today. Cancel the leave in Staff first.`);
        if (doctor.sessions.length === 0) throw businessRule('NO_SESSION_TODAY', `${doctor.fullName} has no OPD session today.`);
        if (status === 'IN_PROGRESS') throw businessRule('INVALID_SESSION_CHANGE', 'OPD is already in progress.');
        const resumed = status === 'PAUSED';
        return saveSession(
          ctx,
          doctor.id,
          date,
          before,
          { status: 'IN_PROGRESS', startedAt: before?.startedAt ?? now, pausedAt: null, delayMinutes: null, delayReason: null },
          `${resumed ? 'Resumed' : 'Started'} OPD of ${doctor.fullName}`,
          tx,
        );
      }

      if (input.action === 'PAUSE') {
        if (status !== 'IN_PROGRESS') throw businessRule('INVALID_SESSION_CHANGE', `OPD is ${SESSION_WORDS[status]}; only a running OPD can be paused.`);
        return saveSession(ctx, doctor.id, date, before, { status: 'PAUSED', pausedAt: now }, `Paused OPD of ${doctor.fullName}`, tx);
      }

      // END: patients still expected or inside need a confirmed second request, listing them.
      const open = await repo.openFor(ctx.user.branchId, doctor.id, date, tx);
      if (open.length > 0 && !input.confirm) {
        const briefs = await patientsService.briefs(ctx, open.flatMap((a) => (a.patientId ? [a.patientId] : [])));
        throw businessRule('PATIENTS_WAITING', `${open.length} patient${open.length === 1 ? ' is' : 's are'} still booked, waiting or with the doctor. Move or cancel them, or confirm to end anyway.`, {
          patients: open.map((a) => ({
            id: a.id,
            tokenNumber: a.tokenNumber,
            name: a.patientId ? (briefs.get(a.patientId)?.fullName ?? 'Patient') : (a.guestName ?? 'Caller'),
            status: a.status,
          })),
        });
      }
      return saveSession(
        ctx,
        doctor.id,
        date,
        before,
        { status: 'ENDED', endedAt: now, pausedAt: null, delayMinutes: null, delayReason: null },
        `Ended OPD of ${doctor.fullName}${open.length > 0 ? ` with ${open.length} patient${open.length === 1 ? '' : 's'} still open` : ''}`,
        tx,
      );
    });
    return sessionView(input.doctorId, date, row);
  },

  // "Running about 20 minutes late": a plain notice for the desk and the waiting room.
  async setDelay(ctx: AuthedContext, input: OpdDelayInput) {
    const date = todayIn(await timezoneOf(ctx));
    const row = await prisma.$transaction(async (tx) => {
      await assertMayRun(ctx, input.doctorId, tx);
      await repo.lockDoctorDay(input.doctorId, date, tx);
      const doctor = await doctorOrThrow(ctx, input.doctorId, date, tx);
      const before = await repo.findSession(ctx.user.branchId, input.doctorId, date, tx);
      assertSessionVersion(before, input.version);
      if (before?.status === 'ENDED') throw businessRule('SESSION_ENDED', `${doctor.fullName}'s OPD has already ended today.`);
      if (doctor.onLeave) throw businessRule('DOCTOR_ON_LEAVE', `${doctor.fullName} is on leave today.`);
      const clear = input.delayMinutes === null;
      return saveSession(
        ctx,
        doctor.id,
        date,
        before,
        { delayMinutes: input.delayMinutes, delayReason: clear ? null : input.delayReason },
        clear ? `Cleared the delay notice of ${doctor.fullName}` : `${doctor.fullName} running ${input.delayMinutes} minutes late: ${input.delayReason}`,
        tx,
      );
    });
    return sessionView(input.doctorId, date, row);
  },

  async slots(ctx: AuthedContext, doctorId: string, date: string) {
    const [day] = await doctorDays(ctx, date, { doctorId });
    if (!day) throw notFound('Doctor');
    const timezone = await timezoneOf(ctx);
    const taken = await repo.takenStarts(doctorId, date, null);
    const now = Date.now();
    return {
      doctor: day.view,
      date,
      slots: slotTimes(day.doctor.sessions).map((s) => {
        const startAt = zonedTime(timezone, date, s.time);
        const isTaken = taken.has(startAt.getTime());
        return { time: s.time, startAt, room: s.room, taken: isTaken, available: !day.doctor.onLeave && !isTaken && startAt.getTime() > now };
      }),
    };
  },

  async book(ctx: AuthedContext, input: CreateAppointmentInput) {
    const patient = input.patientId ? await patientsService.brief(ctx, input.patientId) : null;
    if (patient) assertAlive(patient);
    const guestName = patient ? null : (input.guestName ?? null);
    const guestPhone = patient ? null : (input.guestPhone ?? null);
    const who = patient ? `${patient.fullName} (${patient.mrn})` : `${guestName} (phone booking, ${guestPhone})`;
    const timezone = await timezoneOf(ctx);
    if (input.kind === 'WALK_IN' && input.date !== todayIn(timezone)) throw businessRule('WALK_IN_TODAY_ONLY', 'Walk-ins join today\'s queue. To come another day, book a time.');
    if (input.date < todayIn(timezone)) throw businessRule('SLOT_IN_PAST', 'That day has passed.');

    let warning: string | null = null;
    const row = await prisma.$transaction(async (tx) => {
      // A phone booking may leave the doctor open: it holds the day, and the desk assigns one on arrival.
      if (!input.doctorId) return bookWithoutDoctor(ctx, input, { guestName, guestPhone }, tx);
      await repo.lockDoctorDay(input.doctorId, input.date, tx);
      const doctor = await doctorOrThrow(ctx, input.doctorId, input.date, tx);
      if (input.kind === 'WALK_IN' && doctor.onLeave) throw businessRule('DOCTOR_ON_LEAVE', `${doctor.fullName} is on leave today.`);
      await assertSessionOpen(ctx, doctor.id, input.date, doctor.fullName, tx);
      // A walk-in joins today's queue, so it needs OPD time left: after the last session ends (hospital time) it is over.
      // A supervisor (who can run any doctor's OPD) may still add one, with a written reason.
      const opdIsOver = input.kind === 'WALK_IN' && doctor.sessions.length > 0 && localParts(timezone, new Date()).time >= clock(Math.max(...doctor.sessions.map((s) => s.endMinute)));
      if (opdIsOver) {
        if (input.afterHoursReason) {
          if (!ctx.user.permissions.has('appointments.session.manage')) throw forbidden('Only a supervisor can add a patient after OPD hours.');
        } else {
          throw businessRule('OPD_OVER', `${doctor.fullName}'s OPD is over for today. Book a time on another day, or ask a supervisor to add the patient after hours.`);
        }
      }
      // Overbooking cap (decision 0025): walk-ins per doctor per day, when the hospital sets one.
      if (input.kind === 'WALK_IN' && env.OPD_WALK_IN_LIMIT > 0 && (await repo.walkInCount(doctor.id, input.date, tx)) >= env.OPD_WALK_IN_LIMIT) {
        throw businessRule('WALK_IN_LIMIT', `${doctor.fullName} has taken ${env.OPD_WALK_IN_LIMIT} walk-ins today, the most allowed. Add the patient to another doctor, or book a time.`);
      }
      const slot = input.kind === 'SCHEDULED' ? await claimSlot(ctx, doctor, input.date, input.time!, timezone, null, tx) : null;
      // Booking today with a doctor who has not checked in is allowed; the desk is told so.
      const presence = await presenceFor(ctx, [doctor], input.date, timezone);
      warning = presence?.get(doctor.id) === 'NOT_IN_YET' ? notInYetWarning(doctor.fullName) : null;
      const open = patient ? await repo.findOpenFor(patient.id, doctor.id, input.date, null, tx) : await repo.findOpenForGuest(guestPhone!, doctor.id, input.date, tx);
      if (open) throw businessRule('ALREADY_BOOKED', `${patient?.fullName ?? guestName} already has token ${open.tokenNumber} with ${doctor.fullName} that day.`);
      const tokenNumber = await repo.nextToken(doctor.id, input.date, tx);
      const now = new Date();
      const created = await repo.create(
        {
          ...scope(ctx),
          ...stamp(ctx),
          patientId: patient?.id ?? null,
          guestName,
          guestPhone,
          doctorId: doctor.id,
          date: toDate(input.date),
          startAt: slot?.startAt ?? null,
          slotMinutes: slot?.slotMinutes ?? null,
          room: slot?.room ?? doctor.sessions[0]?.room ?? null,
          kind: input.kind,
          visitType: input.visitType,
          tokenNumber,
          // A walk-in is here already: straight into the queue.
          status: input.kind === 'WALK_IN' ? 'CHECKED_IN' : 'BOOKED',
          checkedInAt: input.kind === 'WALK_IN' ? now : null,
          reason: input.reason,
          note: input.note,
          channel: input.kind === 'WALK_IN' ? 'WALK_IN' : (input.channel ?? 'FRONT_DESK'),
          mode: input.mode,
          videoLink: input.mode === 'TELECONSULT' ? (input.videoLink ?? makeVideoLink()) : null,
        },
        tx,
      );
      if (created.status === 'CHECKED_IN') await placeInLine(ctx.user.branchId, created, tx);
      // A walk-in is standing at the desk: no confirmation needed.
      if (input.kind === 'SCHEDULED' && input.notifyPatient) await queueAppointmentMessage(ctx, 'APPOINTMENT_BOOKED', created, tx);
      await auditService.record(
        ctx,
        {
          action: 'create',
          entity: 'appointment',
          entityId: created.id,
          patientId: patient?.id,
          summary:
            input.kind === 'WALK_IN'
              ? `Added ${who} as walk-in, token ${tokenNumber}, for ${doctor.fullName}${opdIsOver ? `, after OPD hours: ${input.afterHoursReason}` : ''}`
              : `Booked ${who} with ${doctor.fullName} on ${input.date} at ${input.time}, token ${tokenNumber}`,
        },
        tx,
      );
      return created;
    });
    return { ...(await present(ctx, row)), warning };
  },

  async list(ctx: AuthedContext, query: ListAppointmentsQuery) {
    const { rows, total } = await repo.list(ctx.user.branchId, query);
    const l = await lookups(ctx, rows);
    if (query.patientId) {
      const patient = l.patients.get(query.patientId) ?? (await patientsService.briefs(ctx, [query.patientId])).get(query.patientId);
      await auditService.record(ctx, {
        action: 'read',
        entity: 'appointment',
        entityId: query.patientId,
        patientId: query.patientId,
        summary: `Viewed appointments of ${patient ? `${patient.fullName} (${patient.mrn})` : 'a patient'}`,
      });
    }
    // Only for the desk that collects: whether each visit's fee is already paid.
    const fees = ctx.user.permissions.has('billing.bills.create') ? await billingService.appointmentFeeBills(ctx, rows.map((r) => r.id)) : null;
    return toPage(rows.map((r) => ({ ...toAppointment(r, l), feeBill: fees?.get(r.id) ?? null })), total, query);
  },

  // One day's counts per status. `waiting` is those checked in and not yet called.
  async summary(ctx: AuthedContext, query: SummaryQuery): Promise<AppointmentSummaryResponse> {
    const date = query.date ?? todayIn(await timezoneOf(ctx));
    const groups = await repo.countsByStatus(ctx.user.branchId, date, query.doctorId);
    const n = (status: string) => groups.find((g) => g.status === status)?._count._all ?? 0;
    return {
      date,
      booked: n('BOOKED'),
      checkedIn: n('CHECKED_IN'),
      inConsultation: n('IN_CONSULTATION'),
      completed: n('COMPLETED'),
      noShow: n('NO_SHOW'),
      cancelled: n('CANCELLED'),
      waiting: n('CHECKED_IN'),
      total: groups.reduce((sum, g) => sum + g._count._all, 0),
    };
  },

  async get(ctx: AuthedContext, id: string) {
    const row = await appointmentOrThrow(ctx, id);
    const result = await present(ctx, row);
    await auditService.record(ctx, {
      action: 'read',
      entity: 'appointment',
      entityId: id,
      patientId: row.patientId ?? undefined,
      summary: `Viewed the appointment of ${result.patient.fullName} (${result.patient.mrn}) on ${result.date}`,
    });
    return result;
  },

  // For the patient portal (read-only; the portal module audits the read): from 90 days ago on.
  async portalView(ctx: AuthedContext, patientId: string) {
    const timezone = await timezoneOf(ctx);
    const from = new Date(`${todayIn(timezone)}T00:00:00Z`);
    from.setUTCDate(from.getUTCDate() - 90);
    const rows = await repo.recentFor(ctx.user.branchId, patientId, isoDate(from));
    const doctors = await staffService.names(ctx, rows.flatMap((r) => (r.doctorId ? [r.doctorId] : [])));
    return rows.map((a) => ({
      date: isoDate(a.date),
      time: a.startAt ? localParts(timezone, a.startAt).time : null,
      doctorName: (a.doctorId ? doctors.get(a.doctorId) : null) ?? null,
      tokenNumber: a.tokenNumber,
      status: a.status,
    }));
  },

  // For the front desk enquiry: a patient's appointments today (the caller audits the read).
  async todayFor(ctx: AuthedContext, patientId: string, today: string) {
    const rows = (await repo.recentFor(ctx.user.branchId, patientId, today, 10)).filter((r) => isoDate(r.date) === today);
    const timezone = await timezoneOf(ctx);
    const doctors = await staffService.names(ctx, rows.flatMap((r) => (r.doctorId ? [r.doctorId] : [])));
    return rows.map((a) => ({
      id: a.id,
      doctorName: (a.doctorId ? doctors.get(a.doctorId) : null) ?? null,
      time: a.startAt ? localParts(timezone, a.startAt).time : null,
      room: a.room,
      tokenNumber: a.tokenNumber,
      status: a.status,
    }));
  },

  // For OPD, inside its transaction. Starting a visit calls a checked-in patient in.
  async beginConsultation(ctx: AuthedContext, id: string, db: Db) {
    const row = await appointmentOrThrow(ctx, id, db);
    // A visit belongs to a registered patient: a phone booking must be linked first.
    if (!row.patientId) throw needsRecord();
    const patientId = row.patientId;
    if (row.status === 'IN_CONSULTATION') return { ...row, patientId };
    if (row.status !== 'CHECKED_IN') throw businessRule('APPOINTMENT_NOT_READY', 'Check the patient in before starting the consultation.');
    const after = await repo.update(id, { status: 'IN_CONSULTATION', startedAt: new Date(), updatedBy: ctx.user.id }, db);
    return { ...after, patientId };
  },

  // Already completed from the queue is fine: the visit still has to be finished.
  async finishConsultation(ctx: AuthedContext, id: string, db: Db) {
    const row = await appointmentOrThrow(ctx, id, db);
    if (row.status === 'COMPLETED') return row;
    if (row.status !== 'IN_CONSULTATION') throw businessRule('INVALID_STATUS_CHANGE', 'This appointment is not with the doctor.');
    return repo.update(id, { status: 'COMPLETED', completedAt: new Date(), updatedBy: ctx.user.id }, db);
  },

  // Moves an appointment along: arrived, called in, done; or no-show, cancelled.
  async changeStatus(ctx: AuthedContext, id: string, input: ChangeStatusInput) {
    const row = await prisma.$transaction(async (tx) => {
      const before = await appointmentOrThrow(ctx, id, tx);
      assertVersion('appointment', before, input.version);
      const needs = TRANSITIONS[before.status][input.status];
      if (!needs) {
        throw businessRule('INVALID_STATUS_CHANGE', `An appointment that is ${STATUS_WORDS[before.status]} cannot be ${STATUS_WORDS[input.status]}.`);
      }
      if (!ctx.user.permissions.has(needs)) {
        throw forbidden(needs === 'appointments.consult' ? 'Only the doctor (or someone allowed to run consultations) can do this.' : 'You cannot change bookings.');
      }
      if (input.status === 'CHECKED_IN' && !before.patientId) throw needsRecord();
      if (input.status === 'CHECKED_IN' && !before.doctorId) throw doctorFirst();
      if (input.status === 'CHECKED_IN') await assertSessionOpen(ctx, before.doctorId!, isoDate(before.date), null, tx);
      if (input.status === 'CHECKED_IN') assertAlive(await patientsService.brief(ctx, before.patientId!, tx));
      if (input.status === 'NO_SHOW' && before.startAt) {
        // Grace period after the slot, longer by any delay the doctor announced (decision 0025).
        const session = before.doctorId ? await repo.findSession(ctx.user.branchId, before.doctorId, isoDate(before.date), tx) : null;
        const waitMinutes = env.OPD_NO_SHOW_GRACE_MINUTES + (session?.delayMinutes ?? 0);
        const after = before.startAt.getTime() + waitMinutes * 60_000;
        if (after > Date.now()) {
          const timezone = await timezoneOf(ctx);
          throw businessRule('TOO_EARLY_FOR_NO_SHOW', `Wait until ${localParts(timezone, new Date(after)).time} (${waitMinutes} minutes after the appointment time) before marking a no-show.`);
        }
      }
      const now = new Date();
      const after = await repo.update(
        id,
        {
          status: input.status,
          ...(input.status === 'CHECKED_IN' ? { checkedInAt: now } : {}),
          // Undo check-in: back to booked, out of the waiting line.
          ...(input.status === 'BOOKED' ? { checkedInAt: null, queueRank: null } : {}),
          ...(input.status === 'IN_CONSULTATION' ? { startedAt: now } : {}),
          ...(input.status === 'COMPLETED' ? { completedAt: now } : {}),
          ...(input.status === 'CANCELLED' ? { cancelledAt: now, cancelReason: input.reason } : {}),
          updatedBy: ctx.user.id,
        },
        tx,
        input.version,
      );
      if (input.status === 'CHECKED_IN') await placeInLine(ctx.user.branchId, after, tx);
      await auditService.record(
        ctx,
        {
          action: 'update',
          entity: 'appointment',
          entityId: id,
          patientId: before.patientId ?? undefined,
          summary: `Appointment token ${before.tokenNumber} on ${isoDate(before.date)} ${STATUS_WORDS[input.status]}${input.reason ? `: ${input.reason}` : ''}`,
          changes: { status: { from: before.status, to: input.status } },
        },
        tx,
      );
      if (input.status === 'CANCELLED' && before.status === 'BOOKED') await queueAppointmentMessage(ctx, 'APPOINTMENT_CANCELLED', before, tx);
      return after;
    });
    return present(ctx, row);
  },

  // A booked visit moves to another slot, or another doctor. A new doctor or day gives a new token.
  async reschedule(ctx: AuthedContext, id: string, input: RescheduleInput) {
    const timezone = await timezoneOf(ctx);
    const row = await prisma.$transaction(async (tx) => {
      const before = await appointmentOrThrow(ctx, id, tx);
      assertVersion('appointment', before, input.version);
      if (before.status !== 'BOOKED') throw businessRule('INVALID_STATUS_CHANGE', 'Only an appointment the patient has not arrived for can be moved.');
      const doctorId = input.doctorId ?? before.doctorId;
      if (!doctorId) throw doctorFirst();
      await repo.lockDoctorDay(doctorId, input.date, tx);
      const doctor = await doctorOrThrow(ctx, doctorId, input.date, tx);
      await assertSessionOpen(ctx, doctor.id, input.date, doctor.fullName, tx);
      const slot = await claimSlot(ctx, doctor, input.date, input.time, timezone, before.id, tx);
      const sameDay = doctorId === before.doctorId && input.date === isoDate(before.date);
      if (!sameDay && before.patientId && (await repo.findOpenFor(before.patientId, doctorId, input.date, before.id, tx))) {
        throw businessRule('ALREADY_BOOKED', `The patient already has an appointment with ${doctor.fullName} that day.`);
      }
      const tokenNumber = sameDay ? before.tokenNumber : await repo.nextToken(doctorId, input.date, tx);
      const after = await repo.update(
        id,
        { doctorId, date: toDate(input.date), startAt: slot.startAt, slotMinutes: slot.slotMinutes, room: slot.room, tokenNumber, updatedBy: ctx.user.id },
        tx,
        input.version,
      );
      await auditService.record(
        ctx,
        {
          action: 'update',
          entity: 'appointment',
          entityId: id,
          patientId: before.patientId ?? undefined,
          summary: `Moved appointment to ${input.date} at ${input.time} with ${doctor.fullName}`,
          changes: {
            startAt: { from: before.startAt?.toISOString() ?? null, to: slot.startAt.toISOString() },
            ...(doctorId !== before.doctorId ? { doctorId: { from: before.doctorId, to: doctorId } } : {}),
          },
        },
        tx,
      );
      if (input.notifyPatient) await queueAppointmentMessage(ctx, 'APPOINTMENT_MOVED', after, tx);
      return after;
    });
    return present(ctx, row);
  },

  // "Call next": the patient with the lowest token who has checked in goes in to the doctor.
  // Anyone still with the doctor is finished first by OPD, so this refuses while one is inside.
  async callNext(ctx: AuthedContext, doctorId: string) {
    const date = todayIn(await timezoneOf(ctx));
    const row = await prisma.$transaction(async (tx) => {
      await repo.lockDoctorDay(doctorId, date, tx);
      // Calling the first patient starts the OPD; a paused or ended one must be resumed first.
      const session = await repo.findSession(ctx.user.branchId, doctorId, date, tx);
      if (session?.status === 'PAUSED') throw businessRule('SESSION_PAUSED', 'OPD is paused. Resume it before calling the next patient.');
      if (session?.status === 'ENDED') throw businessRule('SESSION_ENDED', 'OPD has ended for today.');
      const inside = await repo.firstWithStatus(ctx.user.branchId, doctorId, date, 'IN_CONSULTATION', tx);
      if (inside) throw businessRule('DOCTOR_BUSY', `Token ${inside.tokenNumber} is still with the doctor. Finish that consultation first.`);
      const next = await repo.firstWithStatus(ctx.user.branchId, doctorId, date, 'CHECKED_IN', tx);
      if (!next) throw businessRule('QUEUE_EMPTY', 'Nobody is waiting. Check patients in as they arrive.');
      if (!session || session.status === 'NOT_STARTED') {
        await saveSession(ctx, doctorId, date, session, { status: 'IN_PROGRESS', startedAt: new Date(), delayMinutes: null, delayReason: null }, 'Started OPD (first patient called in)', tx);
      }
      const after = await repo.update(next.id, { status: 'IN_CONSULTATION', startedAt: new Date(), updatedBy: ctx.user.id }, tx, next.version);
      await auditService.record(
        ctx,
        {
          action: 'update',
          entity: 'appointment',
          entityId: next.id,
          patientId: next.patientId ?? undefined,
          summary: `Called token ${next.tokenNumber} in`,
          changes: { status: { from: 'CHECKED_IN', to: 'IN_CONSULTATION' } },
        },
        tx,
      );
      return after;
    });
    return present(ctx, row);
  },

  // The phone caller has arrived and is now registered: link the record and, by default, check
  // them in so they take their place in the line.
  async linkPatient(ctx: AuthedContext, id: string, input: LinkPatientInput & { checkIn?: boolean }) {
    const row = await prisma.$transaction(async (tx) => {
      const before = await appointmentOrThrow(ctx, id, tx);
      assertVersion('appointment', before, input.version);
      if (before.patientId) throw businessRule('ALREADY_LINKED', 'This appointment already has a patient.');
      if (before.status !== 'BOOKED') throw businessRule('INVALID_STATUS_CHANGE', 'Only a booked appointment can be linked to a patient.');
      const patient = await patientsService.brief(ctx, input.patientId, tx);
      assertAlive(patient);
      const checkInNow = input.checkIn !== false;
      if (checkInNow && !before.doctorId) throw doctorFirst();
      const clash = before.doctorId ? await repo.findOpenFor(patient.id, before.doctorId, isoDate(before.date), before.id, tx) : null;
      if (clash) throw businessRule('ALREADY_BOOKED', `${patient.fullName} already has token ${clash.tokenNumber} with this doctor that day.`);
      if (checkInNow && before.doctorId) await assertSessionOpen(ctx, before.doctorId, isoDate(before.date), null, tx);
      const checkIn = input.checkIn !== false;
      const now = new Date();
      const after = await repo.update(
        id,
        { patientId: patient.id, guestName: null, guestPhone: null, ...(checkIn ? { status: 'CHECKED_IN', checkedInAt: now } : {}), updatedBy: ctx.user.id },
        tx,
        input.version,
      );
      if (checkIn) await placeInLine(ctx.user.branchId, after, tx);
      await auditService.record(
        ctx,
        {
          action: 'update',
          entity: 'appointment',
          entityId: id,
          patientId: patient.id,
          summary: `Linked the phone booking of ${before.guestName} (token ${before.tokenNumber}) to ${patient.fullName} (${patient.mrn})${checkIn ? ' and checked in' : ''}`,
          changes: { patientId: { from: null, to: patient.id } },
        },
        tx,
      );
      return after;
    });
    return present(ctx, row);
  },

  // The consultation bill of this appointment at the fee quoted when it was booked (the doctor's fee
  // for the visit type), made once as a draft; asked again it returns the same bill. Needs a registered
  // patient and a doctor with a fee set, and an appointment that is not cancelled or a no-show.
  async collectFee(ctx: AuthedContext, id: string) {
    return prisma.$transaction(async (tx) => {
      const appt = await appointmentOrThrow(ctx, id, tx);
      if (!appt.patientId) throw businessRule('PATIENT_FIRST', 'Link the registered patient to this booking before collecting the fee.');
      if (!appt.doctorId) throw doctorFirst();
      if (appt.status === 'CANCELLED' || appt.status === 'NO_SHOW') throw businessRule('INVALID_STATUS_CHANGE', 'This appointment was cancelled or missed, so there is no fee to collect.');
      const [feeMinor, doctors] = await Promise.all([staffService.consultationFee(ctx, appt.doctorId, appt.visitType, tx), staffService.names(ctx, [appt.doctorId])]);
      if (!feeMinor) throw businessRule('NO_FEE_SET', "This doctor has no fee set for this visit type. Set it on the doctor's staff profile, or make the bill by hand.");
      const { billId, created } = await billingService.createAppointmentFeeBill(
        ctx,
        { patientId: appt.patientId, appointmentId: appt.id, feeName: `Consultation: ${doctors.get(appt.doctorId) ?? 'doctor'}`, feeMinor },
        tx,
      );
      if (created) {
        await auditService.record(ctx, { action: 'update', entity: 'appointment', entityId: id, patientId: appt.patientId, summary: `Made the consultation bill of token ${appt.tokenNumber} at the quoted fee` }, tx);
      }
      return { billId, feeMinor, created };
    });
  },

  // Phone bookings may have no doctor yet; the desk picks one (and a time, if wanted). The token is given now.
  async assignDoctor(ctx: AuthedContext, id: string, input: AssignDoctorInput) {
    const timezone = await timezoneOf(ctx);
    const row = await prisma.$transaction(async (tx) => {
      const before = await appointmentOrThrow(ctx, id, tx);
      assertVersion('appointment', before, input.version);
      if (before.status !== 'BOOKED') throw businessRule('INVALID_STATUS_CHANGE', 'A doctor can only be chosen before the patient is checked in. Use Move to change it later.');
      if (before.doctorId) throw businessRule('ALREADY_ASSIGNED', 'This booking already has a doctor.');
      const date = isoDate(before.date);
      await repo.lockDoctorDay(input.doctorId, date, tx);
      const doctor = await doctorOrThrow(ctx, input.doctorId, date, tx);
      await assertSessionOpen(ctx, doctor.id, date, doctor.fullName, tx);
      const slot = input.time ? await claimSlot(ctx, doctor, date, input.time, timezone, null, tx) : null;
      const tokenNumber = await repo.nextToken(doctor.id, date, tx);
      const after = await repo.update(
        id,
        { doctorId: doctor.id, tokenNumber, startAt: slot?.startAt ?? null, slotMinutes: slot?.slotMinutes ?? null, room: slot?.room ?? doctor.sessions[0]?.room ?? null, updatedBy: ctx.user.id },
        tx,
        input.version,
      );
      await auditService.record(ctx, { action: 'update', entity: 'appointment', entityId: id, patientId: before.patientId ?? undefined, summary: `Assigned ${doctor.fullName}, token ${tokenNumber}`, changes: { doctorId: { from: null, to: doctor.id } } }, tx);
      return after;
    });
    return present(ctx, row);
  },

  // The desk changes who goes next: to the front, or one place up or down. Only people already
  // waiting have a place. Every move is audited with who it passed.
  async moveInQueue(ctx: AuthedContext, id: string, input: QueueMoveInput) {
    const row = await prisma.$transaction(async (tx) => {
      const before = await appointmentOrThrow(ctx, id, tx);
      assertVersion('appointment', before, input.version);
      if (before.status !== 'CHECKED_IN') throw businessRule('NOT_WAITING', 'Only a patient who is waiting can be moved in the line.');
      const date = isoDate(before.date);
      if (!before.doctorId) throw doctorFirst();
      await repo.lockDoctorDay(before.doctorId, date, tx);
      const line = await repo.waitingLine(ctx.user.branchId, before.doctorId, date, tx);
      const from = line.findIndex((a) => a.id === id);
      if (from === -1) throw businessRule('NOT_WAITING', 'That patient is no longer waiting.');
      const to = input.move === 'FRONT' ? 0 : input.move === 'UP' ? Math.max(0, from - 1) : Math.min(line.length - 1, from + 1);
      if (to === from) return before;
      const order = line.map((a) => a.id);
      order.splice(from, 1);
      order.splice(to, 0, id);
      await repo.setRanks(order, tx);
      const passed = line[to]!;
      await auditService.record(
        ctx,
        {
          action: 'update',
          entity: 'appointment',
          entityId: id,
          patientId: before.patientId ?? undefined,
          summary: `Moved token ${before.tokenNumber} from place ${from + 1} to ${to + 1} in the line (${input.move === 'FRONT' ? 'to the front' : input.move === 'UP' ? 'up' : 'down'}), past token ${passed.tokenNumber}`,
          changes: { queuePlace: { from: from + 1, to: to + 1 } },
        },
        tx,
      );
      return (await repo.find(ctx.user.branchId, id, tx))!;
    });
    return present(ctx, row);
  },

  // A manual reminder from the desk (an automatic day-before run comes with background jobs).
  async remind(ctx: AuthedContext, id: string) {
    const row = await prisma.$transaction(async (tx) => {
      const before = await appointmentOrThrow(ctx, id, tx);
      if (before.status !== 'BOOKED') throw businessRule('INVALID_STATUS_CHANGE', 'Only a booked appointment can be reminded.');
      const messageId = await queueAppointmentMessage(ctx, 'APPOINTMENT_REMINDER', before, tx);
      if (!messageId) throw businessRule('NO_PHONE', 'The patient has no phone number on record.');
      const after = await repo.update(id, { remindedAt: new Date(), updatedBy: ctx.user.id }, tx);
      await auditService.record(ctx, { action: 'update', entity: 'appointment', entityId: id, patientId: before.patientId ?? undefined, summary: `Sent a reminder for token ${before.tokenNumber}` }, tx);
      return after;
    });
    return present(ctx, row);
  },

  async setVideoLink(ctx: AuthedContext, id: string, input: VideoLinkInput) {
    const row = await prisma.$transaction(async (tx) => {
      const before = await appointmentOrThrow(ctx, id, tx);
      assertVersion('appointment', before, input.version);
      if (before.mode !== 'TELECONSULT') throw businessRule('NOT_TELECONSULT', 'Only a teleconsultation has a video link.');
      if (['COMPLETED', 'CANCELLED', 'NO_SHOW'].includes(before.status)) throw businessRule('INVALID_STATUS_CHANGE', 'This appointment is over.');
      const after = await repo.update(id, { videoLink: input.videoLink ?? makeVideoLink(), updatedBy: ctx.user.id }, tx, input.version);
      await auditService.record(ctx, { action: 'update', entity: 'appointment', entityId: id, patientId: before.patientId ?? undefined, summary: 'Changed the video link', changes: { videoLink: { from: before.videoLink, to: after.videoLink } } }, tx);
      return after;
    });
    return present(ctx, row);
  },

  // The waiting-room screen: per doctor today, the token inside and the next few waiting.
  // Names are first name and last initial only; nothing else about the patient is shown.
  async queueBoard(ctx: AuthedContext, filter: { doctorId?: string; departmentId?: string }) {
    const hospital = await settingsService.getHospitalSummary(ctx.user.hospitalId);
    const date = todayIn(hospital.timezone);
    const doctors = await staffService.doctorsOn(ctx, date, filter);
    const [rows, sessions] = await Promise.all([
      repo.queueFor(ctx.user.branchId, date, doctors.map((d) => d.id)),
      repo.sessionsOn(ctx.user.branchId, date, doctors.map((d) => d.id)),
    ]);
    const patients = await patientsService.briefs(ctx, rows.flatMap((r) => (r.patientId ? [r.patientId] : [])));
    const name = (patientId: string | null) => {
      const p = patientId ? (patients.get(patientId) as { firstName?: string; lastName?: string | null } | undefined) : undefined;
      return displayName(p?.firstName, p?.lastName);
    };
    const board = doctors
      .filter((d) => !d.onLeave)
      .map((d) => {
        const mine = rows.filter((r) => r.doctorId === d.id);
        const inside = mine.find((r) => r.status === 'IN_CONSULTATION') ?? null;
        const waiting = mine.filter((r) => r.status === 'CHECKED_IN');
        const s = sessionFields(sessions.find((x) => x.doctorId === d.id) ?? null);
        return {
          sessionStatus: s.sessionStatus,
          delayMinutes: s.delayMinutes,
          delayReason: s.delayReason,
          doctor: { id: d.id, name: d.fullName, specialty: d.specialty, department: d.department?.name ?? null },
          room: inside?.room ?? d.sessions[0]?.room ?? null,
          now: inside ? { tokenNumber: inside.tokenNumber, name: name(inside.patientId), since: inside.startedAt } : null,
          next: waiting.slice(0, 3).map((r) => ({ tokenNumber: r.tokenNumber, name: name(r.patientId) })),
          waiting: waiting.length,
        };
      });
    // Not audited per refresh (every 10 s): it shows what the waiting room already sees on the wall.
    return { hospitalName: hospital.name, date, updatedAt: new Date(), doctors: board };
  },
};
