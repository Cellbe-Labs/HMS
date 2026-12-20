// Matches backend/openapi.yaml: OtTheatre, OtSurgery, OtSchedule, OtChecklistPhase, OtSurgeryItem.

export const SURGERY_STATUSES = ["SCHEDULED", "IN_PROGRESS", "COMPLETED", "CANCELLED"] as const;
export type SurgeryStatus = (typeof SURGERY_STATUSES)[number];

export const SURGERY_STATUS: Record<SurgeryStatus, { label: string; tone: "info" | "primary" | "success" | "neutral" }> = {
  SCHEDULED: { label: "Scheduled", tone: "info" },
  IN_PROGRESS: { label: "In theatre", tone: "primary" },
  COMPLETED: { label: "Completed", tone: "success" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};

export const PRIORITIES = ["ELECTIVE", "EMERGENCY"] as const;
export type Priority = (typeof PRIORITIES)[number];
export const PRIORITY_LABELS: Record<Priority, string> = { ELECTIVE: "Planned", EMERGENCY: "Emergency" };

export const ANAESTHESIA_TYPES = ["GENERAL", "SPINAL", "EPIDURAL", "REGIONAL_BLOCK", "LOCAL", "SEDATION"] as const;
export type AnaesthesiaType = (typeof ANAESTHESIA_TYPES)[number];
export const ANAESTHESIA_LABELS: Record<AnaesthesiaType, string> = {
  GENERAL: "General",
  SPINAL: "Spinal",
  EPIDURAL: "Epidural",
  REGIONAL_BLOCK: "Regional block",
  LOCAL: "Local",
  SEDATION: "Sedation",
};

export interface OtTheatre {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  version: number;
}

export interface OtChecklistPhase {
  phase: "SIGN_IN" | "TIME_OUT" | "SIGN_OUT";
  label: string;
  complete: boolean;
  items: { key: string; label: string; done: boolean; byName: string | null; at: string | null }[];
}

export interface OtNotes {
  findings: string | null;
  procedureDone: string | null;
  implants: string | null;
  bloodLossMl: number | null;
  complications: string | null;
  asaGrade: number | null;
  airway: string | null;
  anaesthesiaDrugs: string | null;
  anaesthesiaStart: string | null;
  anaesthesiaEnd: string | null;
}

export interface OtSurgery {
  id: string;
  surgeryNumber: string;
  patient: { id?: string; mrn?: string; fullName?: string };
  admissionId: string | null;
  theatre: { id: string; code: string; name: string };
  surgeon: { id: string; name: string };
  anaesthetist: { id: string; name: string } | null;
  procedureName: string;
  anaesthesiaType: string | null;
  priority: Priority;
  plannedStart: string;
  plannedEnd: string;
  plannedMinutes: number;
  status: SurgeryStatus;
  startedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  checklist: OtChecklistPhase[];
  notes: OtNotes & { writtenByName: string | null };
  addenda: { id: string; note: string; authorName: string | null; createdAt: string }[];
  items: OtSurgeryItem[];
  // CSSD instrument sets used in the surgery.
  sets: OtSurgerySet[];
  version: number;
}

export interface OtSchedule {
  date: string;
  timezone: string;
  theatres: OtTheatre[];
  surgeries: OtSurgery[];
}

export const ITEM_KINDS = ["CONSUMABLE", "IMPLANT"] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];
export const ITEM_KIND_LABELS: Record<ItemKind, string> = { CONSUMABLE: "Consumable", IMPLANT: "Implant" };

// A CSSD set recorded as used in a surgery (checked issued and in date when recorded).
export interface OtSurgerySet {
  id: string;
  setId: string;
  code: string;
  name: string;
  cycleId: string | null;
  sterileUntil: string | null;
  issuedAt: string | null;
  recordedByName: string | null;
  createdAt: string;
}

// A set CSSD has issued and that is still sterile, to pick for a surgery.
export interface OtIssuedSet {
  id: string;
  code: string;
  name: string;
  sterileUntil: string | null;
  issuedAt: string | null;
  issuedToName: string | null;
}

export interface OtSurgeryItem {
  id: string;
  kind: ItemKind;
  code: string;
  name: string;
  quantity: number;
  unitPriceMinor: number | null;
  taxName: string | null;
  taxRateBasisPoints: number;
  implantSerial: string | null;
  implantBatch: string | null;
  billId: string | null;
  chargedAt: string | null;
  chargeNote: string | null;
  createdAt: string;
}
