import { z } from 'zod';
import { version } from '../../common/optimistic-lock.ts';
import { paginationQuery, sortQuery } from '../../common/pagination.ts';
import { phoneSchema } from '../../common/phone.ts';

export const APPOINTMENT_STATUSES = ['BOOKED', 'CHECKED_IN', 'IN_CONSULTATION', 'COMPLETED', 'NO_SHOW', 'CANCELLED'] as const;
export const APPOINTMENT_KINDS = ['SCHEDULED', 'WALK_IN'] as const;
export const VISIT_TYPES = ['NEW', 'FOLLOW_UP'] as const;
export const APPOINTMENT_CHANNELS = ['FRONT_DESK', 'WALK_IN', 'PHONE', 'ONLINE', 'WHATSAPP'] as const;
export const APPOINTMENT_MODES = ['IN_PERSON', 'TELECONSULT'] as const;
// Where an appointment can be moved to with POST /appointments/:id/status.
export const STATUS_TARGETS = ['BOOKED', 'CHECKED_IN', 'IN_CONSULTATION', 'COMPLETED', 'NO_SHOW', 'CANCELLED'] as const;

const id = z.uuid();
const day = z.iso.date('Enter a date as YYYY-MM-DD');
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Enter a time as HH:MM');
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => value || null);

export const idParams = z.object({ id });

const videoLink = z
  .url({ protocol: /^https$/, message: 'Enter the full https:// link' })
  .max(500)
  .nullish()
  .transform((value) => value || null);

export const doctorsQuery = z.object({ date: day, departmentId: id.optional() });

export const slotsQuery = z.object({ doctorId: id, date: day });

export const createAppointmentBody = z
  .object({
    // A registered patient, or (phone booking) just a name and phone until the patient arrives.
    patientId: id.optional(),
    guestName: z.string().trim().min(2, 'Enter the name').max(120).optional(),
    guestPhone: phoneSchema.optional(),
    // Left out only on a phone booking: the desk decides the doctor when the patient arrives.
    doctorId: id.optional(),
    date: day,
    time: time.nullish().transform((value) => value ?? null),
    kind: z.enum(APPOINTMENT_KINDS),
    visitType: z.enum(VISIT_TYPES),
    reason: optionalText(300),
    note: optionalText(500),
    // How the booking came in; a walk-in is always WALK_IN.
    channel: z.enum(APPOINTMENT_CHANNELS).optional(),
    mode: z.enum(APPOINTMENT_MODES).default('IN_PERSON'),
    // A teleconsult link from any video tool; made for you when VIDEO_PROVIDER is set.
    videoLink: videoLink,
    // Queue an SMS confirmation to the patient's phone.
    notifyPatient: z.boolean().default(true),
    // A supervisor adding a walk-in after OPD hours says why; it is kept in the audit log.
    afterHoursReason: z.string().trim().min(1).max(300).optional(),
  })
  .superRefine((input, ctx) => {
    if (!input.patientId && !(input.guestName && input.guestPhone)) {
      ctx.addIssue({ code: 'custom', path: ['guestName'], message: 'Choose a patient, or enter the name and phone of the caller' });
    }
    if (input.patientId && (input.guestName || input.guestPhone)) {
      ctx.addIssue({ code: 'custom', path: ['guestName'], message: 'Give a patient or a caller name, not both' });
    }
    if (!input.patientId && input.kind === 'WALK_IN') ctx.addIssue({ code: 'custom', path: ['patientId'], message: 'A walk-in is here, so register them first' });
    if (input.kind === 'WALK_IN' && input.mode === 'TELECONSULT') ctx.addIssue({ code: 'custom', path: ['mode'], message: 'A walk-in is here in person' });
    if (!input.doctorId && (input.patientId || input.kind === 'WALK_IN')) ctx.addIssue({ code: 'custom', path: ['doctorId'], message: 'Choose a doctor' });
    if (!input.doctorId && input.time) ctx.addIssue({ code: 'custom', path: ['time'], message: 'Choose a doctor to book a time' });
    if (input.doctorId && input.kind === 'SCHEDULED' && !input.time) ctx.addIssue({ code: 'custom', path: ['time'], message: 'Choose a time' });
    if (input.kind === 'WALK_IN' && input.time) ctx.addIssue({ code: 'custom', path: ['time'], message: 'A walk-in has no time; they join the queue' });
  });

export const listAppointmentsQuery = paginationQuery.extend({
  sort: sortQuery(['startAt', 'tokenNumber']),
  date: day.optional(),
  from: day.optional(),
  to: day.optional(),
  doctorId: id.optional(),
  patientId: id.optional(),
  status: z.enum(APPOINTMENT_STATUSES).optional(),
  // Only phone bookings and people with no record yet (the quick-booking list).
  phoned: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
});

export const summaryQuery = z.object({ date: day.optional(), doctorId: id.optional() });

export const changeStatusBody = z
  .object({ status: z.enum(STATUS_TARGETS), reason: optionalText(300), version })
  .superRefine((input, ctx) => {
    if (input.status === 'CANCELLED' && !input.reason) ctx.addIssue({ code: 'custom', path: ['reason'], message: 'Give the reason' });
  });

export const rescheduleBody = z.object({ doctorId: id.optional(), date: day, time, version, notifyPatient: z.boolean().default(true) });

// The doctor's (or desk's) 'Call next': the first checked-in patient goes in.
export const callNextBody = z.object({ doctorId: id });

export const queueBoardQuery = z.object({ doctorId: id.optional(), departmentId: id.optional() });

// Phone booking arrived: link the registered patient. The appointment keeps its place.
export const linkPatientBody = z.object({ patientId: id, checkIn: z.boolean().optional(), version });

// The desk picks the doctor for a booking that has none yet (optionally with a time).
export const assignDoctorBody = z.object({ doctorId: id, time: time.nullish().transform((value) => value ?? null), version });

// Move one waiting patient in the doctor's line: to the front, up or down one place.
export const queueMoveBody = z.object({ move: z.enum(['FRONT', 'UP', 'DOWN']), version });

export const videoLinkBody = z.object({ videoLink: z.url({ protocol: /^https$/, message: 'Enter the full https:// link' }).max(500).nullable(), version });

// The doctor's OPD today (decision 0025). version is the session's, 0 before anything is recorded.
const sessionVersion = z.number({ error: 'Reload the page and try again.' }).int().min(0);

export const opdSessionBody = z.object({
  doctorId: id,
  action: z.enum(['START', 'PAUSE', 'END']),
  confirm: z.boolean().default(false),
  version: sessionVersion,
});

export const opdDelayBody = z
  .object({
    doctorId: id,
    delayMinutes: z.number().int().min(1, 'Enter at least 1 minute').max(600).nullable(),
    delayReason: optionalText(120),
    version: sessionVersion,
  })
  .superRefine((input, ctx) => {
    if (input.delayMinutes !== null && !input.delayReason) ctx.addIssue({ code: 'custom', path: ['delayReason'], message: 'Say why, in a few words' });
  });

export type OpdSessionInput = z.infer<typeof opdSessionBody>;
export type OpdDelayInput = z.infer<typeof opdDelayBody>;

export type CreateAppointmentInput = z.infer<typeof createAppointmentBody>;
export type SummaryQuery = z.infer<typeof summaryQuery>;
export type ListAppointmentsQuery = z.infer<typeof listAppointmentsQuery>;
export type ChangeStatusInput = z.infer<typeof changeStatusBody>;
export type RescheduleInput = z.infer<typeof rescheduleBody>;
export type LinkPatientInput = z.infer<typeof linkPatientBody>;
export type AssignDoctorInput = z.infer<typeof assignDoctorBody>;
export type QueueMoveInput = z.infer<typeof queueMoveBody>;
export type VideoLinkInput = z.infer<typeof videoLinkBody>;
