// Fails `tsc` when these types drift from backend/openapi.yaml (see shared/api/contract.ts).
import type { ApiSchema, SameFields } from "@/shared/api/contract";
import type { AccountChart, AccountLedger, AccountVoucher, DayBook, DayEndPreview, LedgerStatement, PharmacyPostingStatus, TrialBalance } from "./types";

export const contract: [
  SameFields<AccountLedger, ApiSchema<"AccountLedger">>,
  SameFields<AccountChart, ApiSchema<"AccountChart">>,
  SameFields<AccountVoucher, ApiSchema<"AccountVoucher">>,
  SameFields<LedgerStatement, ApiSchema<"LedgerStatement">>,
  SameFields<TrialBalance, ApiSchema<"TrialBalance">>,
  SameFields<DayBook, ApiSchema<"DayBook">>,
  SameFields<DayEndPreview, ApiSchema<"DayEndPreview">>,
  SameFields<PharmacyPostingStatus, ApiSchema<"PharmacyPostingStatus">>,
] = [true, true, true, true, true, true, true, true];
