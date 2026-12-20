// Fails `tsc` when these types drift from backend/openapi.yaml (see shared/api/contract.ts).
import type { ApiSchema, SameFields } from "@/shared/api/contract";
import type { RadiologyOrder, RadiologyOrderSummary, RadiologyReport } from "./types";

export const contract: [
  SameFields<RadiologyOrderSummary, ApiSchema<"RadiologyOrderSummary">>,
  SameFields<RadiologyOrder, ApiSchema<"RadiologyOrder">>,
  SameFields<RadiologyReport, ApiSchema<"RadiologyReport">>,
] = [true, true, true];
