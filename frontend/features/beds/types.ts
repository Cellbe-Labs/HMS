import type { Tone } from '@/shared/components/status-pill';

export type BedType = 'GENERAL' | 'SEMI_PRIVATE' | 'PRIVATE' | 'ICU';
export const BED_TYPES: readonly BedType[] = ['GENERAL', 'SEMI_PRIVATE', 'PRIVATE', 'ICU'];
export type BedStatus = 'FREE' | 'OCCUPIED' | 'RESERVED' | 'CLEANING';

export interface BedOccupantSummary {
  admissionId: string;
  patientId: string;
  patientName: string;
  uhid: string;
  gender?: string;
  age?: string;
  admittedAt: string;
}

export interface BedSummary {
  id: string;
  code: string;
  bedType: BedType;
  status: BedStatus;
  notes?: string | null;
  wardId: string;
  wardName: string;
  // Set when the ward takes one gender only.
  wardGender?: WardGender | null;
  // Floor of the ward, null when not set.
  wardFloor?: string | null;
  // Floor record of the ward, null when not on one.
  wardFloorId?: string | null;
  roomId: string;
  roomName: string;
  roomCode?: string;
  roomType?: string | null;
  isActive: boolean;
  occupant?: BedOccupantSummary;
}

export type WardGender = "MALE" | "FEMALE";

export interface BedAssignmentDetail {
  id: string;
  bedId: string;
  admissionId: string;
  patientId: string;
  patientName?: string;
  uhid?: string;
  from: string;
  to?: string | null;
  notes?: string | null;
}

export interface BedDetail {
  id: string;
  code: string;
  bedType: BedType;
  status: BedStatus;
  notes?: string | null;
  wardId: string;
  wardName: string;
  roomId: string;
  roomName: string;
  isActive: boolean;
  version: number;
  activeAssignment?: BedAssignmentDetail;
}

export interface RoomSummary {
  id: string;
  wardId: string;
  name: string;
  code: string;
  roomType?: string | null;
  isActive: boolean;
  bedCount: number;
}

export interface BedBoardSummaryResponse {
  total: number;
  free: number;
  occupied: number;
  cleaning: number;
  reserved: number;
  blocked: number;
  floors: { key: string; name: string; free: number; total: number; wards: { wardId: string; wardName: string; free: number; total: number }[] }[];
}

export interface BedFloor {
  id: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  wardCount: number;
  version: number;
}

export interface CreateBedFloorInput {
  name: string;
  sortOrder?: number;
}

export interface UpdateBedFloorInput {
  version: number;
  name?: string;
  sortOrder?: number;
  isActive?: boolean;
}

export interface UpdateRoomInput {
  name?: string;
  roomType?: string | null;
  isActive?: boolean;
}

export interface CreateBedsBulkInput {
  roomId: string;
  count: number;
  prefix: string;
  bedType: BedType;
}

export interface WardSummary {
  id: string;
  name: string;
  code: string;
  floorId?: string | null;
  floor?: string | null;
  description?: string | null;
  gender?: WardGender | null;
  isActive: boolean;
  roomCount: number;
  bedCount: number;
  rooms: RoomSummary[];
}

export interface BedTariffSummary {
  id: string;
  bedType: BedType;
  dailyRateMinor: number;
  taxPercent: number;
  effectiveFrom: string;
  effectiveTo?: string | null;
}

export interface ListBedsQuery {
  wardId?: string;
  floorId?: string;
  bedType?: BedType;
  status?: BedStatus;
  search?: string;
}

export interface UpdateBedStatusInput {
  status: 'FREE' | 'RESERVED' | 'CLEANING';
  notes?: string | null;
}

export interface CreateWardInput {
  name: string;
  code: string;
  floorId?: string | null;
  floor?: string | null;
  description?: string | null;
  gender?: WardGender | null;
}

export interface UpdateWardInput {
  name?: string;
  floorId?: string | null;
  floor?: string | null;
  description?: string | null;
  gender?: WardGender | null;
  isActive?: boolean;
}

export interface CreateRoomInput {
  wardId: string;
  name: string;
  code: string;
  roomType?: string | null;
}

export interface CreateBedInput {
  roomId: string;
  code: string;
  bedType: BedType;
  notes?: string | null;
}

export interface UpdateBedInput {
  code?: string;
  bedType?: BedType;
  notes?: string | null;
  isActive?: boolean;
}

export interface CreateBedTariffInput {
  bedType: BedType;
  dailyRateMinor: number;
  taxPercent: number;
  effectiveFrom: string;
}

export const BED_STATUS_INFO: Record<BedStatus, { label: string; tone: Tone }> = {
  FREE: { label: 'Free', tone: 'success' },
  OCCUPIED: { label: 'Occupied', tone: 'primary' },
  RESERVED: { label: 'Reserved', tone: 'info' },
  CLEANING: { label: 'Cleaning', tone: 'warning' },
};

export const BED_TYPE_LABELS: Record<BedType, string> = {
  GENERAL: 'General Ward',
  SEMI_PRIVATE: 'Semi-Private Room',
  PRIVATE: 'Private Room',
  ICU: 'Intensive Care Unit (ICU)',
};


// Whether a bed's ward takes this patient: a one-gender ward refuses the other gender. A patient
// whose gender is other or not known yet can go anywhere (the API applies the same rule).
export function bedSuits(bed: Pick<BedSummary, "wardGender">, patientGender: string | null | undefined) {
  if (!bed.wardGender || (patientGender !== "MALE" && patientGender !== "FEMALE")) return true;
  return bed.wardGender === patientGender;
}

// ---- Reservations for planned admissions ----
export type BedReservation = import('@/shared/api/openapi').components['schemas']['BedReservation'];
export type CreateBedReservationInput = import('@/shared/api/openapi').components['schemas']['CreateBedReservationInput'];
export type BedReservationStatus = BedReservation['status'];
export const BED_RESERVATION_STATUSES: readonly BedReservationStatus[] = ['HELD', 'USED', 'RELEASED', 'EXPIRED'];
export const RESERVATION_STATUS_INFO: Record<BedReservationStatus, { label: string; tone: Tone }> = {
  HELD: { label: 'Held', tone: 'info' },
  USED: { label: 'Admitted', tone: 'success' },
  RELEASED: { label: 'Released', tone: 'neutral' },
  EXPIRED: { label: 'Expired', tone: 'warning' },
};
// How long a hold has left, in words, and whether it is about to end (under two hours).
export function holdCountdown(expiresAt: string, now: number) {
  const minutes = Math.floor((new Date(expiresAt).getTime() - now) / 60_000);
  if (minutes <= 0) return { text: 'Hold has ended', soon: true };
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const text = days > 0 ? `${days} d ${hours} h left` : hours > 0 ? `${hours} h ${String(minutes % 60).padStart(2, '0')} min left` : `${minutes} min left`;
  return { text, soon: minutes < 120 };
}

export interface ListReservationsQuery {
  page?: number;
  pageSize?: number;
  status?: BedReservationStatus;
  patientId?: string;
  sort?: string;
}
