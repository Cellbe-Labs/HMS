// Fails `tsc` when these types drift from backend/openapi.yaml (see shared/api/contract.ts).
import type { ApiSchema, SameFields } from "@/shared/api/contract";
import type { BillDetail, BillHeadTotal, BillItem, BillPayableSummary, BillSummary, Collections, Corporate, FeesPending, CreditNote, BillingPackage, BillingPackageService, PatientAccount, PaymentLink, PatientRef, Payment, ServiceUsed, ShiftCash, ShiftHandover, Tariff, RefundRequest, DiscountApproval } from "./types";

export const contract: [
  SameFields<PatientRef, ApiSchema<"PatientRef">>,
  SameFields<BillItem, ApiSchema<"BillItem">>,
  SameFields<BillSummary, ApiSchema<"BillSummary">>,
  SameFields<BillDetail, ApiSchema<"BillDetail">>,
  SameFields<Payment, ApiSchema<"Payment">>,
  SameFields<RefundRequest, ApiSchema<"RefundRequest">>,
  SameFields<DiscountApproval, ApiSchema<"DiscountApproval">>,
  SameFields<PatientAccount, ApiSchema<"PatientAccount">>,
  SameFields<ServiceUsed, ApiSchema<"ServiceUsed">>,
  SameFields<Collections, ApiSchema<"Collections">>,
  SameFields<FeesPending, ApiSchema<"FeesPending">>,
  SameFields<ShiftCash, ApiSchema<"ShiftCash">>,
  SameFields<ShiftHandover, ApiSchema<"ShiftHandover">>,
  SameFields<Tariff, ApiSchema<"Tariff">>,
  SameFields<Corporate, ApiSchema<"Corporate">>,
  SameFields<CreditNote, ApiSchema<"CreditNote">>,
  SameFields<BillingPackage, ApiSchema<"BillingPackage">>,
  SameFields<BillingPackageService, ApiSchema<"BillingPackageService">>,
  SameFields<PaymentLink, ApiSchema<"PaymentLink">>,
  SameFields<BillHeadTotal, ApiSchema<"BillHeadTotal">>,
  SameFields<BillPayableSummary, ApiSchema<"BillPayableSummary">>,
] = [true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true];
