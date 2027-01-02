import { auditService } from '../../audit/index.ts';
import { businessRule, notFound } from '../../common/errors.ts';
import { assertVersion } from '../../common/optimistic-lock.ts';
import { publish } from '../../common/events.ts';
import { toPage } from '../../common/pagination.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { env } from '../../config/env.ts';
import { prisma, type Db } from '../../database/client.ts';
import type { RadiologyOrder } from '../../database/generated/client.ts';
import { usersService } from '../auth/index.ts';
import { billingService } from '../billing/index.ts';
import { ipdService } from '../ipd/index.ts';
import { patientsService } from '../patients/index.ts';
import { settingsService } from '../settings/index.ts';
import { staffService } from '../staff/index.ts';
import { radiologyRepository as repo, type RadiologyOrderRow } from './radiology.repository.ts';
import type { AddendumInput, CancelInput, CreateOrderInput, ListOrdersQuery, Modality, PerformInput, ReportInput, ScheduleInput } from './radiology.schemas.ts';

const stamp = (ctx: AuthedContext) => ({ createdBy: ctx.user.id, updatedBy: ctx.user.id });
const scope = (ctx: AuthedContext) => ({ hospitalId: ctx.user.hospitalId, branchId: ctx.user.branchId });

type PatientRef = { id: string; mrn: string; fullName: string };
type Status = RadiologyOrder['status'];

// Radiology staff see a report while it is a draft; everyone else only once it is released.
const canSeeDraft = (ctx: AuthedContext) => ctx.user.permissions.has('radiology.reports.write') || ctx.user.permissions.has('radiology.reports.verify');

// Images exist once the study is performed; before that there is nothing to open.
const HAS_IMAGES: readonly Status[] = ['PERFORMED', 'REPORTED', 'VERIFIED'];

// PACS viewer link: PACS_VIEWER_URL with {accession} replaced, or ?accession= appended.
// Null when no PACS is configured.
export function viewerUrlFor(accessionNumber: string, base: string | null | undefined = env.PACS_VIEWER_URL) {
  if (!base) return null;
  const value = encodeURIComponent(accessionNumber);
  if (base.includes('{accession}')) return base.replaceAll('{accession}', value);
  return `${base}${base.includes('?') ? '&' : '?'}accession=${value}`;
}

// The modality of an IMAGING service, from its code or name (XR-CHEST, "CT brain", "Ultrasound...").
export function guessModality(code: string, name: string): Modality {
  const text = `${code} ${name}`.toUpperCase();
  if (/\bMRI\b|\bMR\b|MAGNETIC/.test(text)) return 'MRI';
  if (/\bCT\b|\bCECT\b|\bNCCT\b|\bHRCT\b|COMPUTED TOMO/.test(text)) return 'CT';
  if (/\bUSG\b|ULTRASOUND|ULTRASONO|DOPPLER|SONO/.test(text)) return 'USG';
  if (/\bXR\b|^XR-|X-RAY|XRAY|RADIOGRAPH/.test(text)) return 'XRAY';
  return 'OTHER';
}

function present(ctx: AuthedContext, row: RadiologyOrderRow, patient: PatientRef | undefined, names: { staff: Map<string, string>; users: Map<string, string> }) {
  const user = (id: string | null) => (id ? { id, name: names.users.get(id) ?? 'Staff' } : null);
  const showReport = row.report && (row.report.status === 'FINAL' || canSeeDraft(ctx));
  return {
    ...summary(row, patient, names.staff),
    opdVisitId: row.opdVisitId,
    admissionId: row.admissionId,
    serviceId: row.serviceId,
    clinicalNotes: row.clinicalNotes,
    orderingDoctorId: row.orderingDoctorId,
    performedBy: user(row.performedBy),
    technicianNote: row.technicianNote,
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    cancelReason: row.cancelReason,
    billId: row.billId,
    chargeNote: row.chargeNote,
    report:
      showReport && row.report
        ? {
            status: row.report.status,
            findings: row.report.findings,
            impression: row.report.impression,
            critical: row.report.critical,
            reportedBy: user(row.report.reportedBy),
            reportedAt: row.report.reportedAt.toISOString(),
            verifiedBy: user(row.report.verifiedBy),
            verifiedAt: row.report.verifiedAt?.toISOString() ?? null,
          }
        : null,
    addenda: row.addenda.map((a) => ({ id: a.id, text: a.text, reason: a.reason, addedBy: user(a.addedBy), addedAt: a.addedAt.toISOString() })),
  };
}

function summary(row: RadiologyOrder, patient: PatientRef | undefined, staff: Map<string, string>, statusOnly = false) {
  return {
    id: row.id,
    accessionNumber: row.accessionNumber,
    patient: patient ? { id: patient.id, mrn: patient.mrn, fullName: patient.fullName } : { id: row.patientId, mrn: '', fullName: 'Unknown patient' },
    source: row.source,
    studyName: row.studyName,
    modality: row.modality,
    bodyPart: row.bodyPart,
    priority: row.priority,
    orderingDoctorName: row.orderingDoctorId && !statusOnly ? (staff.get(row.orderingDoctorId) ?? null) : null,
    status: row.status,
    scheduledAt: row.scheduledAt?.toISOString() ?? null,
    scheduledRoom: statusOnly ? null : row.scheduledRoom,
    performedAt: row.performedAt?.toISOString() ?? null,
    viewerUrl: !statusOnly && HAS_IMAGES.includes(row.status) ? viewerUrlFor(row.accessionNumber) : null,
    createdAt: row.createdAt.toISOString(),
    version: row.version,
  };
}

async function orderOrThrow(ctx: AuthedContext, id: string, db: Db = prisma) {
  const row = await repo.find(ctx.user.branchId, id, db);
  if (!row) throw notFound('Imaging order');
  return row;
}

async function forUpdate(ctx: AuthedContext, id: string, expected: number, tx: Db) {
  const row = await orderOrThrow(ctx, id, tx);
  assertVersion('imaging order', row, expected);
  return row;
}

function requireStatus(row: RadiologyOrder, allowed: readonly Status[], message: string) {
  if (!allowed.includes(row.status)) throw businessRule('INVALID_STATUS_CHANGE', message);
}

// An active IMAGING service from the price master, or a 422.
async function imagingService(ctx: AuthedContext, serviceId: string, db: Db = prisma) {
  const service = (await settingsService.pricedServices(ctx, [serviceId], db)).get(serviceId);
  if (!service) throw notFound('Imaging service');
  if (service.category !== 'IMAGING') throw businessRule('NOT_IMAGING', `${service.name} is not an imaging service. Pick one from the IMAGING services in the price master.`);
  if (!service.isActive) throw businessRule('SERVICE_INACTIVE', `${service.name} is no longer offered.`);
  return service;
}

// An inpatient study on the admission's running bill, inside the ordering transaction, priced on
// the bill's tariff by billing. A stay without an open running bill leaves the order uncharged with
// a note, so the study is never held up by billing.
async function chargeRunningBill(ctx: AuthedContext, patientId: string, admissionId: string, serviceId: string, accessionNumber: string, tx: Db) {
  const running = await ipdService.runningBillFor(ctx, patientId, tx);
  if (!running) return { billId: null, chargeNote: 'The admission has no running bill. Add the study to the bill by hand.' };
  if ((await billingService.runningBill(ctx, running.billId, tx)).status !== 'DRAFT') {
    return { billId: null, chargeNote: 'The running bill is already final. Add the study to a new bill.' };
  }
  const charged = await billingService.addCharge(ctx, { patientId, admissionId, serviceId, quantity: 1, note: `Imaging ${accessionNumber}`, source: 'RADIOLOGY' }, tx);
  return { billId: charged.billId, chargeNote: null };
}

export const radiologyService = {
  async listOrders(ctx: AuthedContext, query: ListOrdersQuery) {
    const matches = query.search ? await patientsService.search(ctx, { search: query.search, page: 1, pageSize: 50, sort: undefined }) : null;
    const { rows, total } = await repo.list(ctx.user.branchId, query, matches ? matches.data.map((p) => p.id) : null);
    const [patients, staff] = await Promise.all([
      patientsService.briefs(ctx, rows.map((r) => r.patientId)),
      staffService.names(ctx, rows.map((r) => r.orderingDoctorId).filter((v): v is string => Boolean(v))),
    ]);
    if (query.patientId) {
      await auditService.record(ctx, { action: 'read', entity: 'radiology_order', entityId: query.patientId, patientId: query.patientId, summary: 'Viewed imaging orders of a patient' });
    }
    // Order status only (front desk): no doctor, room or image link.
    const statusOnly = !ctx.user.permissions.has('radiology.read');
    return toPage(rows.map((r) => summary(r, patients.get(r.patientId), staff, statusOnly)), total, query);
  },

  // Released reports of a patient, newest first, for the clinical summary (the caller audits the
  // read). Only released reports: drafts never leave radiology.
  async releasedReports(ctx: AuthedContext, patientId: string, limit: number) {
    const rows = await repo.releasedForPatient(ctx.user.branchId, patientId, limit);
    return rows
      .filter((r) => r.report)
      .map((r) => ({
        orderId: r.id,
        accessionNumber: r.accessionNumber,
        studyName: r.studyName,
        modality: r.modality,
        bodyPart: r.bodyPart,
        impression: r.report!.impression,
        critical: r.report!.critical,
        verifiedAt: r.report!.verifiedAt?.toISOString() ?? null,
        addendumCount: r.addenda.length,
      }))
      .sort((a, b) => (b.verifiedAt ?? '').localeCompare(a.verifiedAt ?? ''));
  },

  async getOrder(ctx: AuthedContext, id: string) {
    const row = await orderOrThrow(ctx, id);
    const order = await radiologyService.detail(ctx, row);
    await auditService.record(ctx, { action: 'read', entity: 'radiology_order', entityId: id, patientId: row.patientId, summary: `Viewed imaging order ${row.accessionNumber}` });
    return order;
  },

  async detail(ctx: AuthedContext, row: RadiologyOrderRow) {
    const userIds = [row.performedBy, row.report?.reportedBy ?? null, row.report?.verifiedBy ?? null, ...row.addenda.map((a) => a.addedBy)];
    const [patients, staff, users] = await Promise.all([
      patientsService.briefs(ctx, [row.patientId]),
      staffService.names(ctx, row.orderingDoctorId ? [row.orderingDoctorId] : []),
      usersService.names(ctx, userIds),
    ]);
    return present(ctx, row, patients.get(row.patientId), { staff, users });
  },

  // Walk-in and inpatient orders. A walk-in order opens a draft bill for the study, like a walk-in
  // lab order. An inpatient study goes on the admission's running bill in the same transaction,
  // priced on the bill's tariff; if that bill cannot take it (already final, no running bill) the
  // order is still made and chargeNote says why. OPD orders come from the finished visit
  // (events/opd-visit-completed.ts), already on the visit's bill.
  async createOrder(ctx: AuthedContext, input: CreateOrderInput) {
    const patient = await patientsService.brief(ctx, input.patientId);
    if (patient.deceasedAt) throw businessRule('PATIENT_DECEASED', 'This patient has died. Imaging cannot be ordered.');
    const service = await imagingService(ctx, input.serviceId);
    // A doctor who orders without picking one is the ordering doctor. Anyone else ordering for an
    // admitted patient orders for the admitting doctor, who then hears of critical results.
    const orderingDoctorId =
      input.orderingDoctorId ??
      ((await staffService.isDoctorLogin(ctx, ctx.user.id)) ? null : await ipdService.admittingDoctorStaffId(ctx, patient.id)) ??
      (await staffService.staffIdForUser(ctx, ctx.user.id));

    const row = await prisma.$transaction(async (tx) => {
      const admissionId = input.source === 'IPD' ? await ipdService.openAdmissionId(ctx, patient.id, tx) : null;
      if (input.source === 'IPD' && !admissionId) throw businessRule('NOT_ADMITTED', `${patient.fullName} is not admitted. Order it as a walk-in study.`);
      const accessionNumber = await settingsService.nextId(ctx, 'radiology_accession', tx);
      let billId: string | null = null;
      let chargeNote: string | null = null;
      if (input.source === 'WALK_IN') {
        billId = await billingService.createVisitBill(ctx, { patientId: patient.id, note: `Imaging ${accessionNumber}`, fee: null, serviceIds: [service.id] }, tx);
      } else if (input.source === 'IPD') {
        ({ billId, chargeNote } = await chargeRunningBill(ctx, patient.id, admissionId!, service.id, accessionNumber, tx));
      }
      const created = await repo.create(
        {
          ...scope(ctx),
          ...stamp(ctx),
          accessionNumber,
          patientId: patient.id,
          source: input.source,
          admissionId,
          serviceId: service.id,
          studyName: service.name,
          modality: input.modality ?? guessModality(service.code, service.name),
          bodyPart: input.bodyPart,
          priority: input.priority,
          clinicalNotes: input.clinicalNotes,
          orderingDoctorId,
          status: 'ORDERED',
          billId,
          chargeNote,
        },
        tx,
      );
      await auditService.record(
        ctx,
        { action: 'create', entity: 'radiology_order', entityId: created.id, patientId: patient.id, summary: `Ordered ${service.name} (${accessionNumber}) for ${patient.fullName} (${patient.mrn})${chargeNote ? `. Not charged: ${chargeNote}` : billId && input.source === 'IPD' ? '. Charged to the running bill' : ''}` },
        tx,
      );
      return created;
    });
    return radiologyService.detail(ctx, row);
  },

  // Book (or move) the slot on the machine.
  async schedule(ctx: AuthedContext, id: string, input: ScheduleInput) {
    return radiologyService.change(ctx, id, input.version, (before) => {
      requireStatus(before, ['ORDERED', 'SCHEDULED'], 'Only a study not yet performed can be scheduled.');
      return {
        data: { status: 'SCHEDULED', scheduledAt: new Date(input.scheduledAt), scheduledRoom: input.room },
        summary: `${before.status === 'SCHEDULED' ? 'Rescheduled' : 'Scheduled'} ${before.studyName} (${before.accessionNumber})`,
        changes: { status: { from: before.status, to: 'SCHEDULED' }, scheduledAt: { from: before.scheduledAt?.toISOString() ?? null, to: input.scheduledAt } },
      };
    });
  },

  // The technician has taken the images.
  async perform(ctx: AuthedContext, id: string, input: PerformInput) {
    return radiologyService.change(ctx, id, input.version, (before) => {
      requireStatus(before, ['ORDERED', 'SCHEDULED'], 'This study has already been performed or cancelled.');
      return {
        data: { status: 'PERFORMED', performedAt: new Date(), performedBy: ctx.user.id, technicianNote: input.note },
        summary: `Performed ${before.studyName} (${before.accessionNumber})`,
        changes: { status: { from: before.status, to: 'PERFORMED' } },
      };
    });
  },

  // A walk-in study's own draft bill goes with it, so the patient is not asked to pay for a study
  // never done. A bill already final or paid stays for the billing desk to refund or cancel.
  async cancel(ctx: AuthedContext, id: string, input: CancelInput) {
    const cancelled = await radiologyService.change(ctx, id, input.version, (before) => {
      requireStatus(before, ['ORDERED', 'SCHEDULED'], 'A study cannot be cancelled once it has been performed.');
      return {
        data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledBy: ctx.user.id, cancelReason: input.reason },
        summary: `Cancelled ${before.studyName} (${before.accessionNumber}): ${input.reason}`,
        changes: { status: { from: before.status, to: 'CANCELLED' } },
      };
    });
    if (cancelled.source === 'WALK_IN' && cancelled.billId) {
      const bill = await billingService.runningBill(ctx, cancelled.billId);
      if (bill.status === 'DRAFT' && bill.paidMinor === 0) {
        await billingService.cancelBill(ctx, cancelled.billId, { reason: `Imaging ${cancelled.accessionNumber} cancelled: ${input.reason}`, version: bill.version });
      }
    }
    return cancelled;
  },

  // Write or edit the draft report. Never after release: that needs an addendum.
  async saveReport(ctx: AuthedContext, id: string, input: ReportInput) {
    const row = await prisma.$transaction(async (tx) => {
      const before = await forUpdate(ctx, id, input.version, tx);
      if (before.status === 'VERIFIED') throw businessRule('REPORT_RELEASED', 'This report has been released. Add an addendum to correct it.');
      requireStatus(before, ['PERFORMED', 'REPORTED'], 'Mark the study as performed before writing its report.');
      const now = new Date();
      if (before.report) {
        await repo.updateReport(before.id, { findings: input.findings, impression: input.impression, critical: input.critical, reportedBy: ctx.user.id, reportedAt: now, updatedBy: ctx.user.id }, tx);
      } else {
        await repo.createReport({ ...scope(ctx), ...stamp(ctx), orderId: before.id, findings: input.findings, impression: input.impression, critical: input.critical, status: 'DRAFT', reportedBy: ctx.user.id, reportedAt: now }, tx);
      }
      const after = await repo.update(before.id, { status: 'REPORTED', updatedBy: ctx.user.id }, input.version, tx);
      await auditService.record(
        ctx,
        {
          action: before.report ? 'update' : 'create',
          entity: 'radiology_report',
          entityId: before.id,
          patientId: before.patientId,
          summary: `${before.report ? 'Edited' : 'Wrote'} the draft report of ${before.studyName} (${before.accessionNumber})`,
          ...(before.status !== 'REPORTED' ? { changes: { status: { from: before.status, to: 'REPORTED' } } } : {}),
        },
        tx,
      );
      return after;
    });
    return radiologyService.detail(ctx, row);
  },

  // A second radiologist checks and releases the report. After this it never changes. A report
  // marked critical alerts the ordering doctor (RadiologyCriticalFinding), in the same transaction.
  async verify(ctx: AuthedContext, id: string, expectedVersion: number) {
    const row = await prisma.$transaction(async (tx) => {
      const before = await forUpdate(ctx, id, expectedVersion, tx);
      requireStatus(before, ['REPORTED'], 'Only a written draft report can be verified.');
      if (!before.report) throw businessRule('REPORT_MISSING', 'Write the report before verifying it.');
      if (before.report.reportedBy === ctx.user.id) throw businessRule('SAME_PERSON_VERIFY', 'You wrote this report, so another radiologist must verify it.');
      const now = new Date();
      await repo.updateReport(before.id, { status: 'FINAL', verifiedBy: ctx.user.id, verifiedAt: now, updatedBy: ctx.user.id }, tx);
      const after = await repo.update(before.id, { status: 'VERIFIED', updatedBy: ctx.user.id }, expectedVersion, tx);
      await auditService.record(
        ctx,
        {
          action: 'update',
          entity: 'radiology_report',
          entityId: before.id,
          patientId: before.patientId,
          summary: `Verified and released the ${before.report.critical ? 'critical ' : ''}report of ${before.studyName} (${before.accessionNumber})`,
          changes: { status: { from: 'REPORTED', to: 'VERIFIED' } },
        },
        tx,
      );
      if (before.report.critical) {
        await publish(
          ctx,
          {
            name: 'RadiologyCriticalFinding',
            orderId: before.id,
            accessionNumber: before.accessionNumber,
            studyName: before.studyName,
            patientId: before.patientId,
            orderingDoctorId: before.orderingDoctorId,
            branchId: ctx.user.branchId,
            hospitalId: ctx.user.hospitalId,
          },
          tx,
        );
      }
      return after;
    });
    return radiologyService.detail(ctx, row);
  },

  // A correction to a released report. The report itself stays as released.
  async addAddendum(ctx: AuthedContext, id: string, input: AddendumInput) {
    const row = await prisma.$transaction(async (tx) => {
      const before = await forUpdate(ctx, id, input.version, tx);
      requireStatus(before, ['VERIFIED'], 'Only a released report takes an addendum. Edit the draft instead.');
      await repo.createAddendum({ ...scope(ctx), ...stamp(ctx), orderId: before.id, text: input.text, reason: input.reason, addedBy: ctx.user.id, addedAt: new Date() }, tx);
      const after = await repo.update(before.id, { updatedBy: ctx.user.id }, input.version, tx);
      await auditService.record(
        ctx,
        { action: 'create', entity: 'radiology_addendum', entityId: before.id, patientId: before.patientId, summary: `Added an addendum to the report of ${before.studyName} (${before.accessionNumber})${input.reason ? `: ${input.reason}` : ''}` },
        tx,
      );
      return after;
    });
    return radiologyService.detail(ctx, row);
  },

  async change(
    ctx: AuthedContext,
    id: string,
    version: number,
    plan: (before: RadiologyOrderRow) => { data: Parameters<typeof repo.update>[1]; summary: string; changes: Record<string, { from: unknown; to: unknown }> },
  ) {
    const row = await prisma.$transaction(async (tx) => {
      const before = await forUpdate(ctx, id, version, tx);
      const { data, summary: text, changes } = plan(before);
      const after = await repo.update(id, { ...data, updatedBy: ctx.user.id }, version, tx);
      await auditService.record(ctx, { action: 'update', entity: 'radiology_order', entityId: id, patientId: before.patientId, summary: text, changes }, tx);
      return after;
    });
    return radiologyService.detail(ctx, row);
  },
};
