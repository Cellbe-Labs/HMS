// Fails `tsc` when these types drift from backend/openapi.yaml (see shared/api/contract.ts).
import type { ApiSchema, SameFields } from "@/shared/api/contract";
import type { AdmissionDiet, DietOrder, DietServing, DietType, KitchenList, PantryAdmittedPatient, PantryItem, PantryOrder, PantryOrderContext, PantryOrderLine } from "./types";

export const contract: [
  SameFields<DietType, ApiSchema<"DietType">>,
  SameFields<DietOrder, ApiSchema<"DietOrder">>,
  SameFields<AdmissionDiet, ApiSchema<"AdmissionDiet">>,
  SameFields<DietServing, ApiSchema<"DietServing">>,
  SameFields<KitchenList, ApiSchema<"KitchenList">>,
  SameFields<PantryItem, ApiSchema<"PantryItem">>,
  SameFields<PantryAdmittedPatient, ApiSchema<"PantryAdmittedPatient">>,
  SameFields<PantryOrderContext, ApiSchema<"PantryOrderContext">>,
  SameFields<PantryOrder, ApiSchema<"PantryOrder">>,
  SameFields<PantryOrderLine, ApiSchema<"PantryOrder">["lines"][number]>,
] = [true, true, true, true, true, true, true, true, true, true];
