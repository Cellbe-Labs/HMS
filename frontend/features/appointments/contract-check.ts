// Fails `tsc` when these types drift from backend/openapi.yaml (see shared/api/contract.ts).
import type { ApiSchema, SameFields } from "@/shared/api/contract";
import type { Appointment, DoctorDay, DoctorSlots, OpdSession, QueueBoard } from "./types";

export const contract: [
  SameFields<DoctorDay, ApiSchema<"DoctorDay">>,
  SameFields<DoctorSlots, ApiSchema<"DoctorSlots">>,
  SameFields<Appointment, ApiSchema<"Appointment">>,
  SameFields<QueueBoard, ApiSchema<"QueueBoard">>,
  SameFields<OpdSession, ApiSchema<"OpdSession">>,
] = [true, true, true, true, true];
