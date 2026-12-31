// Step 6 (clinical safety) response and request types, matching backend/openapi.yaml.
import type { Tone } from "@/shared/components/status-pill";

export type InteractionSeverity = "MINOR" | "MODERATE" | "MAJOR" | "CONTRAINDICATED";
export type SafetyKind = "INTERACTION" | "DUPLICATE_THERAPY" | "MAX_DAILY_DOSE" | "PREGNANCY" | "AGE";
export type FoodAdvice = "BEFORE_FOOD" | "AFTER_FOOD" | "WITH_FOOD" | "EMPTY_STOMACH" | "ANY_TIME";
export type PregnancyCategory = "A" | "B" | "C" | "D" | "X";

export const SEVERITY_INFO: Record<InteractionSeverity, { label: string; tone: Tone }> = {
  MINOR: { label: "Minor", tone: "neutral" },
  MODERATE: { label: "Moderate", tone: "warning" },
  MAJOR: { label: "Major", tone: "critical" },
  CONTRAINDICATED: { label: "Do not combine", tone: "critical" },
};

export const SAFETY_KIND_LABEL: Record<SafetyKind, string> = {
  INTERACTION: "Interaction",
  DUPLICATE_THERAPY: "Same medicine twice",
  MAX_DAILY_DOSE: "Daily dose",
  PREGNANCY: "Pregnancy",
  AGE: "Age",
};

export const SAFETY_SOURCE_LABEL = { BASKET: "In this basket", RECENT_PRESCRIPTION: "Recent prescription", RECENT_SALE: "Recent sale" } as const;

export const FOOD_ADVICE_LABEL: Record<FoodAdvice, string> = {
  BEFORE_FOOD: "Before food",
  AFTER_FOOD: "After food",
  WITH_FOOD: "With food",
  EMPTY_STOMACH: "On an empty stomach",
  ANY_TIME: "Any time",
};

export interface PharmacyInteraction {
  id: string;
  genericA: string;
  genericB: string;
  severity: InteractionSeverity;
  message: string;
  isActive: boolean;
  version: number;
}

export interface CreatePharmacyInteractionInput {
  genericA: string;
  genericB: string;
  severity: InteractionSeverity;
  message: string;
}

export interface UpdatePharmacyInteractionInput {
  version: number;
  severity?: InteractionSeverity;
  message?: string;
  isActive?: boolean;
}

export interface PharmacyMedicineSafety {
  medicineId: string;
  medicineName: string;
  maxDailyDose: number | null;
  pregnancyCategory: PregnancyCategory | null;
  minAgeYears: number | null;
  version: number | null;
}

export interface UpdatePharmacyMedicineSafetyInput {
  version: number | null;
  maxDailyDose: number | null;
  pregnancyCategory: PregnancyCategory | null;
  minAgeYears: number | null;
}

export interface PharmacySafetyWarning {
  kind: SafetyKind;
  severity: InteractionSeverity;
  blocking: boolean;
  medicineId: string;
  medicine: string;
  otherMedicine: string | null;
  source: "BASKET" | "RECENT_PRESCRIPTION" | "RECENT_SALE";
  message: string;
}

export interface PharmacySafetyCheckItemInput {
  medicineId: string;
  quantity: number;
  prescriptionItemId?: string | null;
}

export interface PharmacySafetyCheckInput {
  patientId?: string | null;
  visitId?: string | null;
  items: PharmacySafetyCheckItemInput[];
}

export interface PharmacyLineCounsellingInput {
  howToTake?: string | null;
  foodAdvice?: FoodAdvice | null;
  warnings?: string | null;
}

export interface PharmacyCounselling {
  medicineId: string;
  medicineName: string;
  howToTake: string | null;
  foodAdvice: FoodAdvice | null;
  warnings: string | null;
}

export interface PharmacyExternalPrescriptionSummary {
  id: string;
  patientId: string | null;
  patientName: string;
  doctorName: string;
  doctorRegistrationNumber: string;
  clinic: string | null;
  prescribedOn: string;
  refillsAllowed: number;
  refillsUsed: number;
  retainUntil: string;
  hasDocument: boolean;
  createdAt: string;
}

export interface PharmacyExternalPrescriptionSale {
  saleId: string;
  saleNumber: string;
  createdAt: string;
}

export interface PharmacyExternalPrescriptionDetail extends PharmacyExternalPrescriptionSummary {
  notes: string | null;
  documentName: string | null;
  sales: PharmacyExternalPrescriptionSale[];
}

export interface CreatePharmacyExternalPrescriptionInput {
  patientId?: string | null;
  patientName: string;
  doctorName: string;
  doctorRegistrationNumber: string;
  clinic?: string | null;
  prescribedOn: string;
  notes?: string | null;
  refillsAllowed?: number;
}

export interface PharmacyPendingItem {
  id: string;
  visitId: string;
  patientId: string;
  patientName: string;
  medicineName: string;
  prescribedQuantity: number;
  dispensedQuantity: number;
  balanceQuantity: number;
  status: "OPEN" | "CLOSED";
  createdAt: string;
  version: number;
}

export interface ClosePharmacyPendingItemInput {
  version: number;
  reason: string;
}

export interface PharmacyWorklistSummary {
  waitingPrescriptions: number;
  openBalances: number;
}

export interface InteractionsQuery {
  page?: number;
  pageSize?: number;
  search?: string;
  severity?: InteractionSeverity;
  isActive?: boolean;
}
