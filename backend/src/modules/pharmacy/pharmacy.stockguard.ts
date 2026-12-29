import { businessRule } from '../../common/errors.ts';

// A held (quarantined) or recalled batch is never sold, dispensed or issued to a ward. Called
// wherever a batch is picked for stock to leave to a patient.
export function assertBatchSellable(batch: { status?: string | null; batchNumber: string }, medicineName: string) {
  if (batch.status === 'RECALLED') {
    throw businessRule('BATCH_RECALLED', `Batch ${batch.batchNumber} of ${medicineName} has been recalled and cannot be sold or dispensed.`);
  }
  if (batch.status === 'QUARANTINED') {
    throw businessRule('BATCH_QUARANTINED', `Batch ${batch.batchNumber} of ${medicineName} is on hold and cannot be sold or dispensed.`);
  }
}
