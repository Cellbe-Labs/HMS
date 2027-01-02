// Response types of the appointments module, written to match backend/openapi.yaml
// (contract-check.ts fails tsc when they drift).
import type { Tone } from "@/shared/components/status-pill";

export const APPOINTMENT_STATUSES = ["BOOKED", "CHECKED_IN", "IN_CONSULTATION", "COMPLETED", "NO_SHOW", "CANCELLED"] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

// Design system tones: planned = info, needs attention = warning (waiting to be seen),
// with the doctor = primary, done = success, gone or cancelled = neutral.
export const APPOINTMENT_STATUS: Record<AppointmentStatus, { label: string; tone: Tone }> = {
  BOOKED: { label: "Booked", tone: "info" },
  CHECKED_IN: { label: "Waiting", tone: "warning" },
  IN_CONSULTATION: { label: "With doctor", tone: "primary" },
  COMPLETED: { label: "Seen", tone: "success" },
  NO_SHOW: { label: "Did not come", tone: "neutral" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};

export type AppointmentKind = "SCHEDULED" | "WALK_IN";
export type VisitType = "NEW" | "FOLLOW_UP";
export const VISIT_TYPE_LABELS: Record<VisitType, string> = { NEW: "New visit", FOLLOW_UP: "Follow-up" };

export const APPOINTMENT_CHANNELS = ["FRONT_DESK", "WALK_IN", "PHONE", "ONLINE", "WHATSAPP"] as const;
export type AppointmentChannel = (typeof APPOINTMENT_CHANNELS)[number];
export const CHANNEL_LABELS: Record<AppointmentChannel, string> = {
  FRONT_DESK: "At the desk",
  WALK_IN: "Walk-in",
  PHONE: "Phone call",
  ONLINE: "Online",
  WHATSAPP: "WhatsApp",
};
export type AppointmentMode = "IN_PERSON" | "TELECONSULT";

// The waiting-room screen (GET /appointments/queue-board).
export interface QueueBoard {
  hospitalName: string;
  date: string;
  updatedAt: string;
  doctors: {
    doctor: { id: string; name: string; specialty: string | null; department: string | null };
    room: string | null;
    now: { tokenNumber: number; name: string; since: string | null } | null;
    next: { tokenNumber: number; name: string }[];
    waiting: number;
    sessionStatus: OpdSessionStatus;
    delayMinutes: number | null;
    delayReason: string | null;
  }[];
}

// The doctor's OPD today (decision 0025). ENDED refuses new bookings and check-ins.
export const OPD_SESSION_STATUSES = ["NOT_STARTED", "IN_PROGRESS", "PAUSED", "ENDED"] as const;
export type OpdSessionStatus = (typeof OPD_SESSION_STATUSES)[number];

// Session fields shared by DoctorDay and the session endpoints' answer.
export interface OpdSessionFields {
  sessionStatus: OpdSessionStatus;
  sessionStartedAt: string | null;
  sessionPausedAt: string | null;
  sessionEndedAt: string | null;
  delayMinutes: number | null;
  delayReason: string | null;
  // 0 while nothing is recorded for the day; sent back on every change.
  sessionVersion: number;
}

export interface OpdSession extends OpdSessionFields {
  doctorId: string;
  date: string;
}

export type OpdSessionAction = "START" | "PAUSE" | "END";

// details of a 422 PATIENTS_WAITING answer to END.
export interface OpenPatient {
  id: string;
  tokenNumber: number;
  name: string;
  status: AppointmentStatus;
}

type Person = { id: string; name: string | null };

// Today only (null on other days): from HR check-in and check-out. A warning, never a block.
export type DoctorPresence = "PRESENT" | "LEFT" | "NOT_IN_YET" | "ON_LEAVE";

export interface DoctorDay extends OpdSessionFields {
  id: string;
  fullName: string;
  specialty: string | null;
  department: Person | null;
  onLeave: boolean;
  presence?: DoctorPresence | null;
  sessions: { start: string; end: string; slotMinutes: number; room: string | null }[];
  slots: number;
  booked: number;
  walkIns: number;
}

export interface Slot {
  time: string;
  startAt: string;
  room: string | null;
  available: boolean;
  taken: boolean;
}

export interface DoctorSlots {
  doctor: DoctorDay;
  date: string;
  slots: Slot[];
}

export interface Appointment {
  // On lists, for staff who make bills: the visit's consultation bill, if one was made.
  feeBill?: { billId: string; paid: boolean } | null;
  id: string;
  // A phone booking has no patient record yet: id is null and the name is the caller's.
  patient: { id: string | null; mrn: string; fullName: string };
  isGuest: boolean;
  guestPhone: string | null;
  // Place in the doctor's waiting line (1 is next); set only while waiting.
  queueRank: number | null;
  // id is null on a phone booking until the desk chooses a doctor.
  doctor: { id: string | null; name: string | null };
  date: string;
  time: string | null;
  startAt: string | null;
  slotMinutes: number | null;
  room: string | null;
  kind: AppointmentKind;
  visitType: VisitType;
  tokenNumber: number;
  status: AppointmentStatus;
  channel: AppointmentChannel;
  mode: AppointmentMode;
  videoLink: string | null;
  remindedAt: string | null;
  reason: string | null;
  note: string | null;
  cancelReason: string | null;
  checkedInAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  bookedBy: Person | null;
  createdAt: string;
  version: number;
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

export interface AppointmentsQuery {
  page: number;
  pageSize: number;
  sort?: string;
  date?: string;
  from?: string;
  to?: string;
  doctorId?: string;
  patientId?: string;
  status?: AppointmentStatus;
  // Only phone bookings and people with no record yet.
  phoned?: boolean;
}

// BOOKED is the "undo check-in" target.
export type StatusTarget = AppointmentStatus;
