// Fails `tsc` when these types drift from backend/openapi.yaml (see shared/api/contract.ts).
import type { ApiSchema, SameFields } from "@/shared/api/contract";
import type { MeResponse, Role, Session, User, UserSummary } from "./types";

export const contract: [
  SameFields<User, ApiSchema<"User">>,
  SameFields<UserSummary, ApiSchema<"UserSummary">>,
  SameFields<MeResponse, ApiSchema<"MeResponse">>,
  SameFields<Role, ApiSchema<"Role">>,
  SameFields<Session, ApiSchema<"Session">>,
] = [true, true, true, true, true];
