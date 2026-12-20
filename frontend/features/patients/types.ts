// Response types for the patients endpoints. Written to match backend/openapi.yaml.

// UNKNOWN: not known yet, e.g. an unconscious patient brought to emergency.
export const GENDERS = ["MALE", "FEMALE", "OTHER", "UNKNOWN"] as const;
export type Gender = (typeof GENDERS)[number];
export const MARITAL_STATUSES = ["SINGLE", "MARRIED", "WIDOWED", "DIVORCED", "SEPARATED"] as const;
export type MaritalStatus = (typeof MARITAL_STATUSES)[number];

export const BLOOD_GROUPS = ["A_POS", "A_NEG", "B_POS", "B_NEG", "AB_POS", "AB_NEG", "O_POS", "O_NEG"] as const;
export type BloodGroup = (typeof BLOOD_GROUPS)[number];

export const ID_PROOF_TYPES = ["AADHAAR", "PAN", "VOTER_ID", "PASSPORT", "DRIVING_LICENCE", "ABHA", "OTHER"] as const;
export type IdProofType = (typeof ID_PROOF_TYPES)[number];

export const ALLERGY_SEVERITIES = ["MILD", "MODERATE", "SEVERE"] as const;

// Drug allergies drive prescribing alerts, so they are told apart.
export const ALLERGY_KINDS = ["DRUG", "FOOD", "OTHER"] as const;
export type AllergyKind = (typeof ALLERGY_KINDS)[number];
export type AllergySeverity = (typeof ALLERGY_SEVERITIES)[number];

export const DOCUMENT_KINDS = ["PREVIOUS_REPORT", "SCAN", "CONSENT_FORM", "ID_PROOF", "INSURANCE_CARD", "OTHER"] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const PATIENT_CATEGORIES = ["GENERAL", "VIP", "STAFF", "CORPORATE", "PMJAY", "CGHS", "ECHS", "OTHER_SCHEME"] as const;
export type PatientCategory = (typeof PATIENT_CATEGORIES)[number];
export const SCHEME_CATEGORIES: readonly PatientCategory[] = ["PMJAY", "CGHS", "ECHS", "OTHER_SCHEME"];

export interface PatientSummary {
  id: string;
  mrn: string;
  fullName: string;
  gender: Gender;
  dateOfBirth: string;
  dobIsEstimated: boolean;
  phone: string;
  city: string | null;
  category: PatientCategory;
  createdAt: string;
}

export interface DuplicatePair {
  a: PatientSummary;
  b: PatientSummary;
  reasons: string[];
}

export interface DuplicateCandidate extends PatientSummary {
  reasons: string[];
}

export interface Allergy {
  id: string;
  kind: AllergyKind;
  allergen: string;
  reaction: string | null;
  severity: AllergySeverity;
}

export interface HistoryEntry {
  id: string;
  description: string;
  // ICD-10 code, chronic conditions only.
  icd10Code: string | null;
  year: number | null;
  notes: string | null;
}

// H/L outside the usual range for the patient's age, H!/L! urgent. Judged by the API.
export type VitalsFlag = "H" | "L" | "H!" | "L!" | null;

export interface VitalsFlags {
  // The age band whose ranges were used, e.g. "Child 1–2 years".
  band: string;
  bp: VitalsFlag;
  pulse: VitalsFlag;
  respiratoryRate: VitalsFlag;
  temperatureC: VitalsFlag;
  spo2: VitalsFlag;
}

export interface Vitals {
  id: string;
  flags: VitalsFlags;
  recordedAt: string;
  systolic: number | null;
  diastolic: number | null;
  pulse: number | null;
  respiratoryRate: number | null;
  temperatureC: number | null;
  spo2: number | null;
  weightKg: number | null;
  heightCm: number | null;
  notes: string | null;
  recordedBy: { id: string; name: string | null } | null;
}

export interface Patient {
  id: string;
  // Goes up on every save; edits send it back (409 STALE_RECORD if someone saved first).
  version: number;
  mrn: string;
  firstName: string;
  middleName: string | null;
  lastName: string | null;
  fullName: string;
  gender: Gender;
  dateOfBirth: string;
  dobIsEstimated: boolean;
  phone: string;
  alternatePhone: string | null;
  email: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  idProof: { type: IdProofType; last4: string } | null;
  emergencyContact: { name: string; relation: string | null; phone: string | null } | null;
  emergencyContact2: { name: string; relation: string | null; phone: string | null } | null;
  guardian: { name: string; relation: string | null; phone: string | null } | null;
  maritalStatus: MaritalStatus | null;
  occupation: string | null;
  nationality: string | null;
  preferredLanguage: string | null;
  referredBy: string | null;
  // A short note every staff member sees; not clinical.
  staffNote: string | null;
  category: PatientCategory;
  categoryCardNumber: string | null;
  corporateName: string | null;
  // Typed in by hand until the ABDM gateway is connected.
  abha: { number: string | null; address: string | null; verifiedAt: string | null } | null;
  hasPhoto: boolean;
  insurance: { insurerName: string; policyNumber: string | null; validUntil: string | null } | null;
  deceasedAt: string | null;
  bloodGroup: BloodGroup | null;
  noKnownAllergies: boolean;
  allergies: Allergy[];
  conditions: HistoryEntry[];
  surgeries: HistoryEntry[];
  latestVitals: Vitals | null;
  createdAt: string;
  updatedAt: string;
}

export interface PatientDocument {
  id: string;
  patientId: string;
  kind: DocumentKind;
  title: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  uploadedBy: { id: string; name: string | null } | null;
}

export interface TimelineEvent {
  // registered, vitals and document come from the patient record; the rest from other features.
  type: "registered" | "vitals" | "document" | "visit" | "lab" | "admission" | "discharge" | "bill" | "medicines";
  at: string;
  title: string;
  detail: string | null;
  by: string | null;
  // Where the record opens, for events from other features.
  href?: string;
}

// ---- Consents ----

export const CONSENT_TYPES = [
  "GENERAL_TREATMENT", "PROCEDURE", "ANAESTHESIA", "BLOOD_TRANSFUSION", "HIGH_RISK", "ICU_ADMISSION", "HIV_TEST", "LAMA",
  "REFUSAL_OF_TREATMENT", "MTP", "PCPNDT", "PHOTO_VIDEO", "RESEARCH", "DATA_SHARING", "OTHER",
] as const;
export type ConsentType = (typeof CONSENT_TYPES)[number];
export const CONSENT_TYPE_LABELS: Record<ConsentType, string> = {
  GENERAL_TREATMENT: "General treatment",
  PROCEDURE: "Procedure or surgery",
  ANAESTHESIA: "Anaesthesia",
  BLOOD_TRANSFUSION: "Blood transfusion",
  HIGH_RISK: "High-risk treatment",
  ICU_ADMISSION: "ICU admission",
  HIV_TEST: "HIV test",
  LAMA: "Leaving against medical advice (LAMA / DAMA)",
  REFUSAL_OF_TREATMENT: "Refusal of treatment",
  MTP: "Termination of pregnancy (MTP Form C)",
  PCPNDT: "Ultrasound in pregnancy (PCPNDT Form F)",
  PHOTO_VIDEO: "Photos or video",
  RESEARCH: "Research",
  DATA_SHARING: "Sharing records",
  OTHER: "Other",
};
// These need to say what exactly is consented to.
export const CONSENT_TYPES_NEEDING_DETAILS: readonly ConsentType[] = ["PROCEDURE", "ANAESTHESIA", "HIGH_RISK", "MTP", "OTHER"];
// Informed consents: the risks are written down and the explaining doctor is named.
export const INFORMED_CONSENT_TYPES: readonly ConsentType[] = ["PROCEDURE", "ANAESTHESIA", "HIGH_RISK", "BLOOD_TRANSFUSION", "MTP"];
export const CONSENT_RELATIONS = ["FATHER", "MOTHER", "SPOUSE", "SON", "DAUGHTER", "LEGAL_GUARDIAN", "OTHER"] as const;
export type ConsentRelation = (typeof CONSENT_RELATIONS)[number];
export const CONSENT_RELATION_LABELS: Record<ConsentRelation, string> = {
  FATHER: "Father",
  MOTHER: "Mother",
  SPOUSE: "Spouse",
  SON: "Son",
  DAUGHTER: "Daughter",
  LEGAL_GUARDIAN: "Legal guardian",
  OTHER: "Other",
};
export const CONSENT_LANGUAGES = ["Hindi", "English", "Marathi", "Gujarati", "Bengali", "Tamil", "Telugu", "Kannada", "Malayalam", "Punjabi", "Odia", "Urdu", "Assamese", "Other"] as const;

export interface Consent {
  id: string;
  type: ConsentType;
  details: string | null;
  nature: string | null;
  risks: string | null;
  alternatives: string | null;
  benefits: string | null;
  givenBy: "PATIENT" | "GUARDIAN";
  signerName: string;
  // A ConsentRelation, or free text on consents recorded before the list.
  signerRelation: string | null;
  guardianIdProof: { type: IdProofType; last4: string } | null;
  signedWith: "SIGNATURE" | "THUMB_IMPRESSION";
  witnessName: string | null;
  witnessRelation: string | null;
  doctorName: string | null;
  doctorRegistrationNumber: string | null;
  language: string | null;
  interpreterName: string | null;
  place: string | null;
  hasSignature: boolean;
  document: { id: string; title: string } | null;
  status: "GIVEN" | "WITHDRAWN";
  givenAt: string;
  recordedBy: { id: string; name: string | null } | null;
  withdrawnAt: string | null;
  withdrawnReason: string | null;
  withdrawnBy: { id: string; name: string | null } | null;
  version: number;
}

