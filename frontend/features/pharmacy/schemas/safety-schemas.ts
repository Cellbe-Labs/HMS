import { z } from "zod";
import type {
  CreatePharmacyExternalPrescriptionInput,
  CreatePharmacyInteractionInput,
  PharmacyLineCounsellingInput,
  UpdatePharmacyMedicineSafetyInput,
} from "../safety-types";

const text = (max: number) => z.string().trim().max(max, `Keep it under ${max} characters`);
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const WHOLE = /^\d+$/;

export const interactionSchema = z
  .object({
    genericA: text(120).min(1, "Enter the first generic name"),
    genericB: text(120).min(1, "Enter the second generic name"),
    severity: z.enum(["MINOR", "MODERATE", "MAJOR", "CONTRAINDICATED"]),
    message: text(300).min(1, "Say what happens and what to do"),
  })
  .refine((v) => v.genericA.toLowerCase() !== v.genericB.toLowerCase(), { path: ["genericB"], message: "Choose two different medicines" });
export type InteractionFormValues = z.infer<typeof interactionSchema>;
export const interactionToBody = (v: InteractionFormValues): CreatePharmacyInteractionInput => ({ ...v });

const optionalWhole = (min: number, max: number, label: string) =>
  z
    .string()
    .trim()
    .refine((v) => v === "" || (WHOLE.test(v) && Number(v) >= min && Number(v) <= max), `${label}: a whole number from ${min} to ${max}, or leave empty`);

export const medicineLimitsSchema = z.object({
  maxDailyDose: optionalWhole(1, 100000, "Daily limit"),
  minAgeYears: optionalWhole(0, 120, "Age"),
  pregnancyCategory: z.enum(["", "A", "B", "C", "D", "X"]),
});
export type MedicineLimitsValues = z.infer<typeof medicineLimitsSchema>;
export const limitsToBody = (v: MedicineLimitsValues, version: number | null): UpdatePharmacyMedicineSafetyInput => ({
  version,
  maxDailyDose: v.maxDailyDose === "" ? null : Number(v.maxDailyDose),
  minAgeYears: v.minAgeYears === "" ? null : Number(v.minAgeYears),
  pregnancyCategory: v.pregnancyCategory === "" ? null : v.pregnancyCategory,
});

export const externalPrescriptionSchema = z.object({
  patientId: z.string(),
  patientName: text(120).min(1, "Enter the patient's name"),
  doctorName: text(120).min(1, "Enter the doctor's name"),
  doctorRegistrationNumber: text(60).min(1, "Enter the registration number"),
  clinic: text(160),
  prescribedOn: z.string().regex(DAY, "Choose the prescription date"),
  refillsAllowed: optionalWhole(0, 12, "Refills"),
  notes: text(500),
});
export type ExternalPrescriptionFormValues = z.infer<typeof externalPrescriptionSchema>;
export const externalToBody = (v: ExternalPrescriptionFormValues): CreatePharmacyExternalPrescriptionInput => ({
  patientId: v.patientId || null,
  patientName: v.patientName,
  doctorName: v.doctorName,
  doctorRegistrationNumber: v.doctorRegistrationNumber,
  clinic: v.clinic || null,
  prescribedOn: v.prescribedOn,
  notes: v.notes || null,
  refillsAllowed: v.refillsAllowed === "" ? 0 : Number(v.refillsAllowed),
});

export const closePendingSchema = z.object({ reason: text(200).min(1, "Say why the balance is not needed") });

// The counselling kept for one medicine; empty fields are left out so nothing is saved for a blank form.
export function counsellingToBody(c: { howToTake: string; foodAdvice: string; warnings: string } | undefined): PharmacyLineCounsellingInput | null {
  if (!c || (!c.howToTake.trim() && !c.foodAdvice && !c.warnings.trim())) return null;
  return {
    howToTake: c.howToTake.trim() || null,
    foodAdvice: (c.foodAdvice || null) as PharmacyLineCounsellingInput["foodAdvice"],
    warnings: c.warnings.trim() || null,
  };
}
