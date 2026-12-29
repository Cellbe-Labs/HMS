// Response types for the settings endpoints. Written to match backend/openapi.yaml.

// What the public website shows: GET /public/hospital (no login).
export interface PublicHospital {
  name: string;
  // Same-origin path to the logo image, or null when none is uploaded.
  logoUrl: string | null;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  state: string;
  postalCode: string;
  phone: string;
  email: string | null;
  website: string | null;
  departments: { name: string; kind: DepartmentKind }[];
}

export interface Hospital {
  id: string;
  // Goes up on every save; edits send it back (409 STALE_RECORD if someone saved first).
  version: number;
  name: string;
  legalName: string | null;
  logoUrl: string | null;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  phone: string;
  email: string | null;
  website: string | null;
  taxNumber: string | null;
  registrationNumber: string | null;
  // Retail drug licence number(s), printed on pharmacy invoices.
  drugLicenceNumber: string | null;
  // ABDM Health Facility Registry ID.
  hfrId: string | null;
  timezone: string;
  currency: string;
  sessionIdleMinutes: number;
  // Where the hospital is, for GPS-checked staff check-in; null until set.
  latitude: number | null;
  longitude: number | null;
  // How far from that point a self check-in still counts as inside.
  geofenceRadiusMeters: number;
  branch: { id: string; code: string; name: string } | null;
  updatedAt: string;
}

export const DEPARTMENT_KINDS = ["CLINICAL", "DIAGNOSTIC", "SUPPORT", "ADMINISTRATIVE"] as const;
export type DepartmentKind = (typeof DEPARTMENT_KINDS)[number];

export const DEPARTMENT_KIND_LABELS: Record<DepartmentKind, string> = {
  CLINICAL: "Clinical",
  DIAGNOSTIC: "Diagnostic",
  SUPPORT: "Support",
  ADMINISTRATIVE: "Administrative",
};

export interface Department {
  id: string;
  // Goes up on every save; edits send it back (409 STALE_RECORD if someone saved first).
  version: number;
  code: string;
  name: string;
  kind: DepartmentKind;
  // Directory details for the front desk; null when not set.
  floor: string | null;
  wing: string | null;
  opdTimings: string | null;
  phone: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Tax {
  id: string;
  // Goes up on every save; edits send it back (409 STALE_RECORD if someone saved first).
  version: number;
  name: string;
  rateBasisPoints: number;
  isActive: boolean;
}

// The first seven are the original categories; the rest are the IPD bill heads.
export const SERVICE_CATEGORIES = [
  "CONSULTATION",
  "PROCEDURE",
  "ROOM",
  "LAB_TEST",
  "IMAGING",
  "NURSING",
  "OTHER",
  "DOCTOR_VISIT",
  "SURGEON_FEE",
  "ANAESTHESIA",
  "OT",
  "ICU",
  "PHARMACY",
  "INJECTION_IV",
  "CONSUMABLE",
  "IMPLANT",
  "BLOOD",
  "DIET",
  "EQUIPMENT",
  "PHYSIOTHERAPY",
  "AMBULANCE",
  "REGISTRATION",
  "MISC",
] as const;
export type ServiceCategory = (typeof SERVICE_CATEGORIES)[number];

export const SERVICE_CATEGORY_LABELS: Record<ServiceCategory, string> = {
  CONSULTATION: "Consultation",
  PROCEDURE: "Procedure",
  ROOM: "Room",
  LAB_TEST: "Lab test",
  IMAGING: "Imaging",
  NURSING: "Nursing",
  OTHER: "Other",
  DOCTOR_VISIT: "Doctor visit",
  SURGEON_FEE: "Surgeon fee",
  ANAESTHESIA: "Anaesthesia",
  OT: "Operation theatre",
  ICU: "ICU",
  PHARMACY: "Medicines",
  INJECTION_IV: "Injection or IV fluid",
  CONSUMABLE: "Consumable",
  IMPLANT: "Implant",
  BLOOD: "Blood product",
  DIET: "Diet",
  EQUIPMENT: "Equipment",
  PHYSIOTHERAPY: "Physiotherapy",
  AMBULANCE: "Ambulance",
  REGISTRATION: "Registration",
  MISC: "Miscellaneous",
};

export interface Service {
  id: string;
  // Goes up on every save; edits send it back (409 STALE_RECORD if someone saved first).
  version: number;
  code: string;
  name: string;
  category: ServiceCategory;
  departmentId: string | null;
  priceMinor: number;
  taxId: string | null;
  hsnSac?: string | null;
  isActive: boolean;
  department: { id: string; name: string } | null;
  tax: { id: string; name: string; rateBasisPoints: number } | null;
}

export interface IdFormat {
  id: string;
  // Goes up on every save; edits send it back (409 STALE_RECORD if someone saved first).
  version: number;
  key: string;
  label: string;
  prefix: string;
  includeYear: boolean;
  padding: number;
  resetRule: IdResetRule;
  nextValue: number;
  currentPeriod: number | null;
  lastIssuedAt: string | null;
  // An ID has been issued: prefix, padding and includeYear can no longer change.
  locked: boolean;
  // A GST invoice sequence: IDs at most 16 characters.
  invoice: boolean;
  nextId: string;
}

export interface ListQuery {
  page: number;
  pageSize: number;
  search?: string;
  isActive?: boolean;
}

export interface DepartmentsQuery extends ListQuery {
  kind?: DepartmentKind;
  // API sort: "name", "-name", "code", "kind" ...
  sort?: string;
}

export interface ServicesQuery extends ListQuery {
  category?: ServiceCategory;
  departmentId?: string;
  // API sort: "name", "code", "price", each with a leading - for descending.
  sort?: string;
}

export const ID_RESET_RULES = ["NEVER", "CALENDAR_YEAR", "FINANCIAL_YEAR"] as const;
export type IdResetRule = (typeof ID_RESET_RULES)[number];

export const ID_RESET_RULE_LABELS: Record<IdResetRule, string> = {
  NEVER: "Never restarts",
  CALENDAR_YEAR: "Restarts on 1 January",
  FINANCIAL_YEAR: "Restarts on 1 April (financial year)",
};
