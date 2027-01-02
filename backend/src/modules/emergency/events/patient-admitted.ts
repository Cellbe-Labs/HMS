import { auditService } from '../../../audit/index.ts';
import { businessRule } from '../../../common/errors.ts';
import { subscribe, type IpdPatientAdmittedEvent } from '../../../common/events.ts';
import type { AuthedContext } from '../../../common/request-context.ts';
import type { Db } from '../../../database/client.ts';
import { emergencyRepository as repo } from '../emergency.repository.ts';

// An admission from Emergency closes its case in the same transaction, whichever screen made it,
// so a patient is never both on a ward and waiting on the emergency board.
export async function closeCaseOnAdmission(ctx: AuthedContext, event: IpdPatientAdmittedEvent, tx: Db) {
  if (!event.emergencyCaseId) return;
  const c = await repo.findCaseById(ctx.user.branchId, event.emergencyCaseId, tx);
  if (!c || c.patientId !== event.patientId || (c.status !== 'WAITING' && c.status !== 'IN_TREATMENT')) {
    throw businessRule('EMERGENCY_CASE_NOT_OPEN', 'That emergency case is not open for this patient. Choose another case.');
  }
  await repo.updateCase(
    c.id,
    { status: 'ADMITTED', admissionId: event.admissionId, disposition: `Admitted as ${event.admissionNumber}`, dischargedAt: new Date(), updatedBy: ctx.user.id },
    c.version,
    tx,
  );
  await auditService.record(
    ctx,
    {
      action: 'update',
      entity: 'emergency_case',
      entityId: c.id,
      patientId: c.patientId,
      summary: `Emergency case ${c.caseNumber} admitted as ${event.admissionNumber}`,
      changes: { status: { from: c.status, to: 'ADMITTED' } },
    },
    tx,
  );
}

export function registerEmergencyPatientAdmitted() {
  subscribe('IpdPatientAdmitted', closeCaseOnAdmission);
}
