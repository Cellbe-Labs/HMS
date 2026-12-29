// Fails `tsc` when these types drift from backend/openapi.yaml (see shared/api/contract.ts).
import type { ApiSchema, SameFields } from "@/shared/api/contract";
import type { StaffByUserResponse, StaffMember, StaffProfile } from "./types";

export const contract: [
  SameFields<StaffMember, ApiSchema<"StaffMember">>,
  SameFields<StaffProfile, ApiSchema<"StaffProfile">>,
  SameFields<StaffByUserResponse, ApiSchema<"StaffByUserResponse">>,
] = [true, true, true];
