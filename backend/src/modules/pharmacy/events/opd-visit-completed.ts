import { subscribe } from '../../../common/events.ts';
import { notificationsService } from '../../notifications/index.ts';
import { safetyService } from '../pharmacy.safety.service.ts';

// A finished OPD visit with medicines reaches the pharmacy: it waits on the dispense worklist and the
// pharmacists are told. Runs inside the visit's own transaction.
export function registerPharmacyOpdVisitCompleted() {
  subscribe('OpdVisitCompleted', async (ctx, event, tx) => {
    const medicineCount = event.medicineCount ?? 0;
    if (medicineCount === 0) return;
    await safetyService.onPrescriptionReady(ctx, { ...event, medicineCount }, tx);
    await notificationsService.onPharmacyRxReady(ctx, { visitId: event.visitId, patientId: event.patientId, medicineCount, branchId: event.branchId, hospitalId: event.hospitalId }, tx);
  });
}
