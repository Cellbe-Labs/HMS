import { z } from "zod";
import { CONSENT_RELATIONS, CONSENT_TYPES, CONSENT_TYPES_NEEDING_DETAILS, ID_PROOF_TYPES, INFORMED_CONSENT_TYPES } from "../types";

// Recording a consent, the way Indian hospitals take it (NABH): the same rules as the API. Some
// types need details; informed consents need the risks and the explaining doctor; a guardian says
// how they are related; a thumb impression needs a witness; an interpreter is named; and the
// signer declares it was explained in their language. The patient's age (under 18 needs a
// guardian) is checked by the API.

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => value || null);

export const consentSchema = z
  .object({
    type: z.enum(CONSENT_TYPES, "Choose what the consent is for"),
    details: optional(500),
    nature: optional(1000),
    risks: optional(1000),
    alternatives: optional(1000),
    benefits: optional(1000),
    givenBy: z.enum(["PATIENT", "GUARDIAN"]),
    signerName: z.string().trim().min(1, "Enter who signed").max(120),
    signerRelation: z
      .enum(CONSENT_RELATIONS)
      .or(z.literal(""))
      .transform((value) => value || null),
    guardianIdType: z.enum(ID_PROOF_TYPES).or(z.literal("")),
    guardianIdNumber: z.string().trim().max(40),
    signedWith: z.enum(["SIGNATURE", "THUMB_IMPRESSION"]),
    witnessName: optional(120),
    witnessRelation: optional(60),
    doctorName: optional(120),
    doctorRegistrationNumber: optional(40),
    language: optional(40),
    byInterpreter: z.boolean(),
    interpreterName: optional(120),
    place: optional(120),
    declarationAccepted: z.boolean(),
    signaturePng: z.string().nullable(),
    documentId: z.string().transform((value) => value || null),
  })
  .superRefine((form, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (CONSENT_TYPES_NEEDING_DETAILS.includes(form.type) && !form.details) issue("details", "Say what the consent is for");
    if (INFORMED_CONSENT_TYPES.includes(form.type)) {
      if (!form.risks) issue("risks", "Write down the risks explained");
      if (!form.doctorName) issue("doctorName", "Name the doctor who explained it");
    }
    if (form.givenBy === "GUARDIAN" && !form.signerRelation) issue("signerRelation", "Say how the guardian is related");
    if (form.givenBy === "GUARDIAN" && form.guardianIdType && !form.guardianIdNumber) issue("guardianIdNumber", "Enter the ID number");
    if (form.signedWith === "THUMB_IMPRESSION" && !form.witnessName) issue("witnessName", "A thumb impression needs a witness");
    if (form.byInterpreter && !form.interpreterName) issue("interpreterName", "Enter the interpreter's name");
    if (!form.declarationAccepted) issue("declarationAccepted", "The signer must confirm this");
    if (!form.signaturePng && !form.documentId) issue("signaturePng", "Have them sign, or choose the scanned form");
  })
  // declarationAccepted is checked above, so it is always true here.
  .transform(({ guardianIdType, guardianIdNumber, ...form }) => ({
    ...form,
    declarationAccepted: true as const,
    interpreterName: form.byInterpreter ? form.interpreterName : null,
    guardianIdProof: form.givenBy === "GUARDIAN" && guardianIdType && guardianIdNumber ? { type: guardianIdType, number: guardianIdNumber } : null,
  }));

export type ConsentFormInput = z.input<typeof consentSchema>;
export type ConsentBody = z.output<typeof consentSchema>;

export const withdrawSchema = z.object({ reason: z.string().trim().min(1, "Give the reason").max(300) });
