// Fails `tsc` when these types drift from backend/openapi.yaml (see shared/api/contract.ts).
import type { ApiSchema, SameFields } from "@/shared/api/contract";
import type { OtChecklistPhase, OtIssuedSet, OtSchedule, OtSurgery, OtSurgeryItem, OtSurgerySet, OtTheatre } from "./types";

export const contract: [
  SameFields<OtTheatre, ApiSchema<"OtTheatre">>,
  SameFields<OtSurgery, ApiSchema<"OtSurgery">>,
  SameFields<OtSchedule, ApiSchema<"OtSchedule">>,
  SameFields<OtChecklistPhase, ApiSchema<"OtChecklistPhase">>,
  SameFields<OtSurgeryItem, ApiSchema<"OtSurgeryItem">>,
  SameFields<OtSurgerySet, ApiSchema<"OtSurgerySet">>,
  SameFields<OtIssuedSet, ApiSchema<"OtIssuedSet">>,
] = [true, true, true, true, true, true, true];
