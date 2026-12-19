import { registerIpdPatientDeceased } from '../modules/ipd/events/patient-deceased.ts';
import { registerPortalPatientDeceased } from '../modules/portal/events/patient-deceased.ts';

// What other modules do when a patient's death is first recorded (PatientsDeceased).
const handlers: Array<() => void> = [registerIpdPatientDeceased, registerPortalPatientDeceased];

export function registerPatientDeceasedHandlers(): void {
  for (const register of handlers) register();
}
