import { auditService } from '../../audit/index.ts';
import { businessRule, notFound } from '../../common/errors.ts';
import { staleRecord } from '../../common/optimistic-lock.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { prisma, type Db } from '../../database/client.ts';
import { usersService } from '../auth/index.ts';
import { staffService } from '../staff/index.ts';
import { ipdRepository as repo } from './ipd.repository.ts';

export const stamp = (ctx: AuthedContext) => ({ createdBy: ctx.user.id, updatedBy: ctx.user.id });
export const scope = (ctx: AuthedContext) => ({ hospitalId: ctx.user.hospitalId, branchId: ctx.user.branchId });

export const rupees = (minor: number) => `₹${(minor / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export type Admission = NonNullable<Awaited<ReturnType<typeof repo.findAdmissionById>>>;

export async function admissionOrThrow(ctx: AuthedContext, id: string, db: Db = prisma) {
  const admission = await repo.findAdmissionById(ctx.user.branchId, id, db);
  if (!admission) throw notFound('Admission');
  return admission;
}

export function assertOpen(admission: Admission, what: string) {
  if (admission.status !== 'ADMITTED') {
    throw businessRule('ADMISSION_NOT_ACTIVE', `This patient has been discharged. ${what} is only possible during the stay.`);
  }
}

// When a claim on the admission row fails: say why in words.
export async function claimFailed(ctx: AuthedContext, id: string, db: Db): Promise<never> {
  const now = await repo.findAdmissionById(ctx.user.branchId, id, db);
  if (!now) throw notFound('Admission');
  if (now.status === 'DISCHARGED') throw businessRule('ALREADY_DISCHARGED', 'This patient has already been discharged.');
  throw staleRecord('admission', now.version);
}

export async function readAudit(ctx: AuthedContext, admission: Pick<Admission, 'id' | 'patientId' | 'admissionNumber'>, what: string, db: Db = prisma) {
  await auditService.record(
    ctx,
    { action: 'read', entity: 'ipd_admission', entityId: admission.id, patientId: admission.patientId, summary: `Viewed ${what} of admission ${admission.admissionNumber}` },
    db,
  );
}

// The admitting doctor is stored as the doctor's login (user id) when they have one, otherwise as
// their staff id, so any active doctor can be chosen (a doctor needs no login to admit a patient).
export async function resolveAdmittingDoctor(ctx: AuthedContext, id: string, db: Db) {
  if (await staffService.isDoctorLogin(ctx, id, db)) return { id, login: true };
  const doctor = await staffService.activeDoctor(ctx, id, db);
  if (!doctor) throw businessRule('NOT_A_DOCTOR', 'Choose an active doctor as the admitting doctor.');
  return doctor.userId ? { id: doctor.userId, login: true } : { id: doctor.id, login: false };
}

// id -> name for admitting doctors, whether stored as a login or as a staff id.
export async function namesOfDoctors(ctx: AuthedContext, ids: string[]) {
  const unique = [...new Set(ids)];
  const names = new Map(await usersService.names(ctx, unique));
  const missing = unique.filter((id) => !names.has(id));
  if (missing.length > 0) for (const [id, name] of await staffService.names(ctx, missing)) names.set(id, name);
  return names;
}
