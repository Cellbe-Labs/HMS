import { subscribe } from '../../../common/events.ts';
import { dischargeService } from '../discharge.service.ts';

// A death recorded elsewhere (emergency, mortuary) closes the patient's open stay and frees the
// bed, inside the recording transaction.
export function registerIpdPatientDeceased() {
  subscribe('PatientsDeceased', async (ctx, event, tx) => {
    await dischargeService.closeOnDeath(ctx, event.patientId, event.diedAt, tx);
  });
}
