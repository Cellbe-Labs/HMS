// Response types of the billing module, written to match backend/openapi.yaml
// (contract-check.ts fails tsc when they drift).
import type { Tone } from "@/shared/components/status-pill";

export const BILL_STATUSES = ["DRAFT", "FINAL", "CANCELLED"] as const;
export type BillStatus = (typeof BILL_STATUSES)[number];

// Design system tones: still open = info, done = success, inactive = neutral. "Due" is shown
// separately, as warning, because it needs someone to act.
export const BILL_STATUS: Record<BillStatus, { label: string; tone: Tone }> = {
  DRAFT: { label: "Draft", tone: "info" },
  FINAL: { label: "Final", tone: "success" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};

// Where the bill was made. An inpatient (IPD) running bill is finalised only at discharge.
export const BILL_SOURCES = ["MANUAL", "OPD", "IPD", "PHARMACY"] as const;
export type BillSource = (typeof BILL_SOURCES)[number];
export const BILL_SOURCE_LABELS: Record<BillSource, string> = { MANUAL: "Billing desk", OPD: "OPD visit", IPD: "Inpatient stay", PHARMACY: "Pharmacy sale" };

export const PAYMENT_KINDS = ["PAYMENT", "DEPOSIT", "REFUND"] as const;
export type PaymentKind = (typeof PAYMENT_KINDS)[number];
export const PAYMENT_KIND_LABELS: Record<PaymentKind, string> = { PAYMENT: "Payment", DEPOSIT: "Deposit", REFUND: "Refund" };

// ADVANCE moves money between a bill and the patient's deposit; it is not a way to pay in.
export const MONEY_MODES = ["CASH", "CARD", "UPI", "BANK_TRANSFER", "CHEQUE"] as const;
export const PAYMENT_MODES = [...MONEY_MODES, "ADVANCE"] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];
export const PAYMENT_MODE_LABELS: Record<PaymentMode, string> = {
  CASH: "Cash",
  CARD: "Card",
  UPI: "UPI",
  BANK_TRANSFER: "Bank transfer",
  CHEQUE: "Cheque",
  ADVANCE: "From deposit",
};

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

// A bill line's category: a service category (PHARMACY for medicines the pharmacy sold).
export type BillItemCategory = ServiceCategory;
export const BILL_ITEM_CATEGORY_LABELS: Record<BillItemCategory, string> = SERVICE_CATEGORY_LABELS;

// The sections an inpatient bill is grouped and printed in (backend billing/bill-heads.ts).
export type BillHead =
  | "REGISTRATION"
  | "ROOM"
  | "ICU"
  | "NURSING"
  | "DOCTOR"
  | "SURGEON_FEE"
  | "ANAESTHESIA"
  | "OT"
  | "PROCEDURE"
  | "LAB"
  | "IMAGING"
  | "PHARMACY"
  | "INJECTION_IV"
  | "CONSUMABLE"
  | "IMPLANT"
  | "BLOOD"
  | "DIET"
  | "EQUIPMENT"
  | "PHYSIOTHERAPY"
  | "AMBULANCE"
  | "MISC";

// Which head a line's category falls under, for grouping lines on screen and in print.
const HEAD_OF_CATEGORY: Partial<Record<string, BillHead>> = {
  REGISTRATION: "REGISTRATION",
  ROOM: "ROOM",
  ICU: "ICU",
  NURSING: "NURSING",
  CONSULTATION: "DOCTOR",
  DOCTOR_VISIT: "DOCTOR",
  SURGEON_FEE: "SURGEON_FEE",
  ANAESTHESIA: "ANAESTHESIA",
  OT: "OT",
  PROCEDURE: "PROCEDURE",
  LAB_TEST: "LAB",
  IMAGING: "IMAGING",
  PHARMACY: "PHARMACY",
  INJECTION_IV: "INJECTION_IV",
  CONSUMABLE: "CONSUMABLE",
  IMPLANT: "IMPLANT",
  BLOOD: "BLOOD",
  DIET: "DIET",
  EQUIPMENT: "EQUIPMENT",
  PHYSIOTHERAPY: "PHYSIOTHERAPY",
  AMBULANCE: "AMBULANCE",
};
export const headOfCategory = (category: string): BillHead => HEAD_OF_CATEGORY[category] ?? "MISC";

export interface BillHeadTotal {
  head: BillHead;
  label: string;
  itemCount: number;
  // Quantity x price, before discount and tax.
  grossMinor: number;
  discountMinor: number;
  taxMinor: number;
  totalMinor: number;
}

// Who pays what on a bill.
export interface BillPayableSummary {
  totalMinor: number;
  payerShareMinor: number;
  creditedMinor: number;
  patientShareMinor: number;
  depositAppliedMinor: number;
  otherPaidMinor: number;
  patientPayableMinor: number;
}

type Person = { id: string; name: string | null };

export interface PatientRef {
  id: string;
  mrn: string;
  fullName: string;
}

export interface BillItem {
  id: string;
  serviceId: string | null;
  code: string;
  name: string;
  category: BillItemCategory;
  // HSN or SAC code copied from the service, printed on the bill.
  hsnSac?: string | null;
  quantity: number;
  unitPriceMinor: number;
  discountMinor: number;
  taxName: string | null;
  taxRateBasisPoints: number;
  taxMinor: number;
  totalMinor: number;
  // Charged at zero because the bill's package covers it.
  includedInPackage?: boolean;
}

// The fee bill of a visit is found by its note, which holds an internal id; say what it is instead.
export const billNoteText = (note: string) => note.replace(/^OPD appointment [0-9a-f-]{36}$/i, "OPD consultation");

export interface BillSummary {
  id: string;
  billNumber: string | null;
  status: BillStatus;
  source: BillSource;
  patient: PatientRef;
  subtotalMinor: number;
  discountMinor: number;
  taxMinor: number;
  totalMinor: number;
  paidMinor: number;
  dueMinor: number;
  // What the patient still owes once the payer (company, insurer, scheme) pays its share.
  patientDueMinor: number;
  // A running inpatient stay: its cost so far with room charges, and what is due after the deposit.
  stayEstimate?: { totalMinor: number; dueMinor: number } | null;
  creditedMinor: number;
  payer: { kind: PayerKind; name: string | null; corporateId: string | null; shareMinor: number };
  tariff: { id: string; name: string } | null;
  itemCount: number;
  createdAt: string;
  finalisedAt: string | null;
  version: number;
}

export interface Payment {
  id: string;
  receiptNumber: string;
  kind: PaymentKind;
  mode: PaymentMode;
  amountMinor: number;
  reference: string | null;
  note: string | null;
  patient: PatientRef;
  bill: { id: string; billNumber: string | null } | null;
  receivedAt: string;
  receivedBy: Person | null;
  // On one receipt only: what its bill still owed once this receipt was in.
  billDueAfterMinor?: number | null;
}

export interface BillDetail extends BillSummary {
  patientDetails: { gender: string | null; dateOfBirth: string | null; phone: string | null; address: string | null };
  // Stay bills only: who treated, which department, and when the patient came and left.
  stay?: { admissionNumber: string; doctorName: string | null; departmentName: string | null; admittedAt: string; dischargedAt: string | null } | null;
  // Advance the patient holds now, not yet used on a bill.
  depositHeldMinor: number;
  note: string | null;
  discountReason: string | null;
  tariffOverrideReason: string | null;
  discountApprovedBy: Person | null;
  createdBy: Person | null;
  finalisedBy: Person | null;
  cancelledAt: string | null;
  cancelledBy: Person | null;
  cancelReason: string | null;
  items: BillItem[];
  payments: Payment[];
  // The lines by bill head, in print order, and who pays what.
  heads: BillHeadTotal[];
  payable: BillPayableSummary;
  package?: { id: string; name: string; validUntil: string | null; includes: { serviceId: string; quantity: number }[] } | null;
}

export interface PatientAccount {
  billedMinor: number;
  paidMinor: number;
  dueMinor: number;
  depositBalanceMinor: number;
  draftBills: number;
  unpaidBills: number;
  lastPaymentAt: string | null;
}

export interface ServiceUsed {
  id: string;
  bill: { id: string; billNumber: string | null; status: BillStatus };
  code: string;
  name: string;
  category: BillItemCategory;
  quantity: number;
  totalMinor: number;
  at: string;
}

export interface Collections {
  date: string;
  byMode: { mode: PaymentMode; receivedMinor: number; refundedMinor: number; netMinor: number; count: number }[];
  receivedMinor: number;
  refundedMinor: number;
  netMinor: number;
}

// The day's unpaid OPD bills (GET /billing/fees-pending).
export interface FeesPending {
  date: string;
  count: number;
  dueMinor: number;
}

export interface ShiftCash {
  userId: string;
  from: string;
  to: string;
  byMode: { mode: PaymentMode; receivedMinor: number; refundedMinor: number; netMinor: number; count: number }[];
  receivedMinor: number;
  refundedMinor: number;
  netMinor: number;
}

interface ListQuery {
  page: number;
  pageSize: number;
  search?: string;
  sort?: string;
}

export interface BillsQuery extends ListQuery {
  patientId?: string;
  status?: BillStatus;
  unpaid?: boolean;
  from?: string;
  to?: string;
}

export interface PaymentsQuery extends ListQuery {
  patientId?: string;
  billId?: string;
  kind?: PaymentKind;
  mode?: PaymentMode;
  from?: string;
  to?: string;
  mine?: boolean;
}

// ---- Tariffs, corporate clients and credit notes --------------------------------------------------

export const PAYER_KINDS = ["SELF", "CORPORATE", "INSURANCE", "SCHEME"] as const;
export type PayerKind = (typeof PAYER_KINDS)[number];
export const PAYER_KIND_LABELS: Record<PayerKind, string> = {
  SELF: "Patient pays",
  CORPORATE: "Company pays",
  INSURANCE: "Insurance",
  SCHEME: "Government scheme",
};

// Patient categories (patients module), repeated here: features share no code.
export const PATIENT_CATEGORIES = ["GENERAL", "VIP", "STAFF", "CORPORATE", "PMJAY", "CGHS", "ECHS", "OTHER_SCHEME"] as const;
export type PatientCategory = (typeof PATIENT_CATEGORIES)[number];
export const PATIENT_CATEGORY_LABELS: Record<PatientCategory, string> = {
  GENERAL: "General",
  VIP: "VIP",
  STAFF: "Staff",
  CORPORATE: "Corporate",
  PMJAY: "PM-JAY",
  CGHS: "CGHS",
  ECHS: "ECHS",
  OTHER_SCHEME: "Other scheme",
};

export interface Tariff {
  id: string;
  code: string;
  name: string;
  payerKind: PayerKind;
  categories: PatientCategory[];
  corporate: { id: string; name: string | null } | null;
  payerShareBasisPoints: number;
  isActive: boolean;
  note: string | null;
  rateCount: number;
  version: number;
}

export interface TariffRate {
  serviceId: string;
  priceMinor: number;
}

export interface TariffDetail extends Tariff {
  rates: TariffRate[];
}

export interface PatientTariff {
  category: PatientCategory;
  tariff: { id: string; name: string; payerKind: PayerKind; payerName: string | null; payerShareBasisPoints: number; rates: TariffRate[] } | null;
}

export interface Corporate {
  id: string;
  code: string;
  name: string;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  address: string | null;
  creditDays: number;
  creditLimitMinor: number | null;
  isActive: boolean;
  version: number;
}

export interface CreditNote {
  id: string;
  creditNoteNumber: string;
  bill: { id: string; billNumber: string | null };
  patientId: string;
  amountMinor: number;
  reason: string;
  issuedAt: string;
}

// ---- Packages ----

export interface BillingPackageService {
  serviceId: string;
  code: string;
  name: string;
  quantity: number;
}

export interface BillingPackage {
  id: string;
  code: string;
  name: string;
  priceMinor: number;
  taxName: string | null;
  taxRateBasisPoints: number;
  validityDays: number;
  exclusions: string | null;
  isActive: boolean;
  services: BillingPackageService[];
  version: number;
}

// ---- Online payment links ----

export const PAYMENT_LINK_STATUSES = ["CREATED", "PAID", "EXPIRED", "CANCELLED"] as const;
export type PaymentLinkStatus = (typeof PAYMENT_LINK_STATUSES)[number];
export const PAYMENT_LINK_STATUS: Record<PaymentLinkStatus, { label: string; tone: Tone }> = {
  CREATED: { label: "Open", tone: "info" },
  PAID: { label: "Paid", tone: "success" },
  EXPIRED: { label: "Expired", tone: "neutral" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};
export const PAYMENT_LINK_MODES = ["UPI", "CARD", "BANK_TRANSFER"] as const;
export type PaymentLinkMode = (typeof PAYMENT_LINK_MODES)[number];

export interface PaymentLink {
  id: string;
  billId: string;
  amountMinor: number;
  status: PaymentLinkStatus;
  expiresAt: string;
  provider: string;
  url: string | null;
  notSentReason: string | null;
  paidAt: string | null;
  paymentId: string | null;
  gatewayPaymentRef: string | null;
  cancelledAt: string | null;
  cancelledBy: Person | null;
  createdAt: string;
  createdBy: Person | null;
  version: number;
}

// A walk-in lab order is billed as a visit bill whose note names the lab order; say so instead of "OPD visit".
export function billSourceLabel(b: { source: BillSource; note?: string | null }) {
  return b.source === "OPD" && b.note?.startsWith("Imaging") ? "Walk-in imaging" : b.source === "OPD" && b.note?.startsWith("Lab order") ? "Walk-in lab order" : BILL_SOURCE_LABELS[b.source];
}

// One saved end-of-shift sign-off (POST and GET /billing/shift-handovers).
export interface ShiftHandover {
  id: string;
  userId: string;
  userName: string | null;
  shiftStart: string;
  shiftEnd: string;
  byMode: ShiftCash["byMode"];
  netMinor: number;
  openingCashMinor: number;
  expectedCashMinor: number;
  countedCashMinor: number;
  differenceMinor: number;
  signedOffBy: string;
  notes: string | null;
  createdAt: string;
}

export interface ShiftHandoverBody {
  from: string;
  to: string;
  openingCashMinor: number;
  countedCashMinor: number;
  signedOffBy: string;
  notes?: string | null;
}

// ---- Refund requests (a second person approves) ----

export const REFUND_STATUS: Record<"REQUESTED" | "APPROVED" | "PAID" | "REJECTED", { label: string; tone: Tone }> = {
  REQUESTED: { label: "Waiting for approval", tone: "warning" },
  APPROVED: { label: "Approved, not paid yet", tone: "info" },
  PAID: { label: "Paid", tone: "success" },
  REJECTED: { label: "Rejected", tone: "neutral" },
};

export interface RefundRequest {
  id: string;
  status: "REQUESTED" | "APPROVED" | "PAID" | "REJECTED";
  patient: PatientRef;
  billId: string | null;
  billNumber: string | null;
  mode: PaymentMode;
  amountMinor: number;
  reason: string;
  requestedBy: Person | null;
  requestedAt: string;
  approvedBy: Person | null;
  approvedAt: string | null;
  paymentId: string | null;
  version: number;
}

export interface DiscountApproval {
  id: string;
  patient: PatientRef;
  subtotalMinor: number;
  discountMinor: number;
  totalMinor: number;
  discountReason: string | null;
  requestedBy: Person | null;
  requestedAt: string;
  version: number;
}

export interface Approvals {
  refunds: RefundRequest[];
  discounts: DiscountApproval[];
}

// Who still has to pay (GET /billing/to-collect).
export interface ToCollectBill {
  id: string;
  billNumber: string | null;
  status: BillStatus;
  source: BillSummary["source"];
  running: boolean;
  dueMinor: number;
  categories: string[];
  createdAt: string;
}
export interface ToCollectRow {
  patient: BillSummary["patient"];
  dueMinor: number;
  bills: ToCollectBill[];
}
export interface ToCollectPage {
  data: ToCollectRow[];
  meta: { page: number; pageSize: number; total: number };
  summary: { dueMinor: number };
}
