import { subscribe } from '../../../common/events.ts';
import { portalService } from '../portal.service.ts';

// A recorded death switches off the links shared with the patient, inside the recording transaction.
export function registerPortalPatientDeceased() {
  subscribe('PatientsDeceased', async (ctx, event, tx) => {
    await portalService.revokeOnDeath(ctx, event.patientId, tx);
  });
}
