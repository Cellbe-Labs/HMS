import type {
  BedsBedReleasedEvent,
  BloodbankUnitIssuedEvent,
  CssdLoadRecalledEvent,
  InventoryStockLowEvent,
  IpdPatientAdmittedEvent,
  LabCriticalResultEvent,
  LabResultVerifiedEvent,
  PharmacyNearExpiryEvent,
  PharmacyStockLowEvent,
  RadiologyCriticalFindingEvent,
} from '../../common/events.ts';
import { businessRule, notFound } from '../../common/errors.ts';
import { skipTake, toPage } from '../../common/pagination.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import type { Db } from '../../database/client.ts';
import { usersService } from '../auth/index.ts';
import { staffService } from '../staff/index.ts';
import { notificationsRepository as repo, type NewNotification } from './notifications.repository.ts';
import { CRITICAL_KINDS, type ListNotificationsQuery } from './notifications.schemas.ts';

export const NOTIFICATION_KINDS = ['LAB_RESULT', 'LAB_CRITICAL', 'RADIOLOGY_CRITICAL', 'PHARMACY_STOCK_LOW', 'PHARMACY_RX_READY', 'PHARMACY_NEAR_EXPIRY', 'INVENTORY_STOCK_LOW', 'IPD_ADMISSION', 'CSSD_RECALL', 'BED_TO_CLEAN', 'BLOOD_ISSUED'] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

interface Message {
  title: string;
  body: string | null;
  link: string | null;
}

interface Delivery {
  kind: NotificationKind;
  recipients: (string | null | undefined)[];
  entityId: string;
  patientId?: string | null;
  branchId: string;
  hospitalId: string;
  // The person who caused the event already knows; leave them out.
  skipActor?: boolean;
  // Do not repeat an alert the user has not read yet (low stock fires on every sale below the level).
  skipIfUnread?: boolean;
  // Text per recipient, so nobody reads more than their permissions allow.
  message: (userId: string) => Message;
}

async function deliver(ctx: AuthedContext, d: Delivery, tx: Db) {
  let recipients = [...new Set(d.recipients.filter((id): id is string => !!id))];
  if (d.skipActor) recipients = recipients.filter((id) => id !== ctx.user.id);
  if (d.skipIfUnread) {
    const already = await repo.usersWithUnread(recipients, d.kind, d.entityId, tx);
    recipients = recipients.filter((id) => !already.has(id));
  }
  const rows: NewNotification[] = recipients.map((userId) => ({
    hospitalId: d.hospitalId,
    branchId: d.branchId,
    userId,
    kind: d.kind,
    entityId: d.entityId,
    patientId: d.patientId ?? null,
    ...d.message(userId),
    createdBy: ctx.user.id,
    updatedBy: ctx.user.id,
  }));
  await repo.createMany(rows, tx);
}

const holders = async (ctx: AuthedContext, branchId: string, permission: string, tx: Db) =>
  new Set(await usersService.idsWithPermission(ctx, branchId, permission, tx));

async function ownOrThrow(ctx: AuthedContext, id: string) {
  // Someone else's notification is "not found", never "forbidden": its existence is not revealed.
  const row = await repo.findOwn(ctx.user.id, id);
  if (!row) throw notFound('Notification');
  return row;
}


export const notificationsService = {
  // ---- The current user's own notifications ------------------------------------------------

  async list(ctx: AuthedContext, query: ListNotificationsQuery) {
    const { rows, total } = await repo.list(ctx.user.id, { unread: query.unread, critical: query.critical, ...skipTake(query) });
    return toPage(rows, total, query);
  },

  async counts(ctx: AuthedContext) {
    const [unread, critical] = await Promise.all([repo.countUnread(ctx.user.id), repo.countUnacknowledgedCritical(ctx.user.id)]);
    return { unread, critical };
  },

  async markRead(ctx: AuthedContext, id: string) {
    await ownOrThrow(ctx, id);
    await repo.markRead(ctx.user.id, id);
    return (await repo.findOwn(ctx.user.id, id))!;
  },

  async markAllRead(ctx: AuthedContext) {
    return { updated: await repo.markAllRead(ctx.user.id) };
  },

  async acknowledge(ctx: AuthedContext, id: string) {
    const row = await ownOrThrow(ctx, id);
    if (!(CRITICAL_KINDS as readonly string[]).includes(row.kind)) throw businessRule('NOT_CRITICAL', 'Only critical alerts need an acknowledgement.');
    await repo.acknowledge(ctx.user.id, id);
    return (await repo.findOwn(ctx.user.id, id))!;
  },

  // ---- Event handlers (run inside the publisher's transaction) -------------------------------

  // Lab orders name the doctor's staff record; notifications go to their login.
  async onLabResultVerified(ctx: AuthedContext, e: LabResultVerifiedEvent, tx: Db) {
    const doctorUserId = await staffService.userId(ctx, e.orderingDoctorId, tx);
    if (!doctorUserId) return;
    const labReaders = await holders(ctx, e.branchId, 'lab.read', tx);
    await deliver(
      ctx,
      {
        kind: 'LAB_RESULT',
        recipients: [doctorUserId],
        entityId: e.orderId,
        patientId: e.patientId,
        branchId: e.branchId,
        hospitalId: e.hospitalId,
        skipActor: true,
        message: (userId) =>
          labReaders.has(userId)
            ? { title: 'Lab result ready', body: 'Results for a test you ordered are verified.', link: `/lab/orders/${e.orderId}` }
            : { title: 'Lab result ready', body: 'Results for a test you ordered are verified. Ask the lab for the report.', link: null },
      },
      tx,
    );
  },

  // Sent to the ordering doctor and everyone who verifies lab results. Stays until acknowledged.
  async onLabCriticalResult(ctx: AuthedContext, e: LabCriticalResultEvent, tx: Db) {
    const [labReaders, verifiers, doctorUserId] = await Promise.all([
      holders(ctx, e.branchId, 'lab.read', tx),
      holders(ctx, e.branchId, 'lab.results.verify', tx),
      staffService.userId(ctx, e.orderingDoctorId, tx),
    ]);
    const level = e.flag === 'HH' ? 'critically high' : 'critically low';
    await deliver(
      ctx,
      {
        kind: 'LAB_CRITICAL',
        recipients: [doctorUserId, ...verifiers],
        entityId: e.orderId,
        patientId: e.patientId,
        branchId: e.branchId,
        hospitalId: e.hospitalId,
        skipActor: true,
        message: (userId) =>
          labReaders.has(userId)
            ? { title: `Critical value: ${e.parameterName}`, body: `${e.value} is ${level}. Review the patient now.`, link: `/lab/orders/${e.orderId}` }
            : { title: 'Critical lab value', body: 'A patient of yours has a critical lab result. Contact the lab now.', link: null },
      },
      tx,
    );
  },

  // A released imaging report marked critical: to the ordering doctor and the radiologists who
  // release reports. Stays until acknowledged, like a critical lab value.
  async onRadiologyCriticalFinding(ctx: AuthedContext, e: RadiologyCriticalFindingEvent, tx: Db) {
    const [readers, verifiers, doctorUserId] = await Promise.all([
      holders(ctx, e.branchId, 'radiology.read', tx),
      holders(ctx, e.branchId, 'radiology.reports.verify', tx),
      staffService.userId(ctx, e.orderingDoctorId, tx),
    ]);
    await deliver(
      ctx,
      {
        kind: 'RADIOLOGY_CRITICAL',
        recipients: [doctorUserId, ...verifiers],
        entityId: e.orderId,
        patientId: e.patientId,
        branchId: e.branchId,
        hospitalId: e.hospitalId,
        skipActor: true,
        message: (userId) =>
          readers.has(userId)
            ? { title: `Critical imaging finding: ${e.studyName}`, body: `Report ${e.accessionNumber} has a critical finding. Review the patient now.`, link: `/radiology/orders/${e.orderId}` }
            : { title: 'Critical imaging finding', body: 'A patient of yours has a critical imaging report. Contact radiology now.', link: null },
      },
      tx,
    );
  },

  async onPharmacyStockLow(ctx: AuthedContext, e: PharmacyStockLowEvent, tx: Db) {
    const managers = await usersService.idsWithPermission(ctx, e.branchId, 'pharmacy.medicines.manage', tx);
    await deliver(
      ctx,
      {
        kind: 'PHARMACY_STOCK_LOW',
        recipients: managers,
        entityId: e.medicineId,
        branchId: e.branchId,
        hospitalId: e.hospitalId,
        skipIfUnread: true,
        message: () => ({
          title: `Low stock: ${e.medicineName}`,
          body: `${e.currentStock} left, reorder level ${e.reorderLevel}.`,
          link: '/pharmacy/medicines',
        }),
      },
      tx,
    );
  },

  // One alert per near-expiry scan, not one per batch: the first event of a run delivers it, the rest
  // find it unread (same branch, same entity) and add nothing. Counts only; no patient data.
  async onPharmacyNearExpiry(ctx: AuthedContext, e: PharmacyNearExpiryEvent, tx: Db) {
    const managers = await usersService.idsWithPermission(ctx, e.branchId, 'pharmacy.dispense', tx);
    const count = e.runBatchCount ?? 1;
    await deliver(
      ctx,
      {
        kind: 'PHARMACY_NEAR_EXPIRY',
        recipients: managers,
        entityId: e.branchId,
        branchId: e.branchId,
        hospitalId: e.hospitalId,
        skipIfUnread: true,
        message: () => ({
          title: 'Medicines nearing expiry',
          body: count === 1 ? `${e.medicineName}, batch ${e.batchNumber}, expires ${e.expiryDate}.` : `${count} batches are inside their near-expiry window, the soonest being ${e.medicineName} (${e.expiryDate}).`,
          link: '/pharmacy/near-expiry',
        }),
      },
      tx,
    );
  },

  // A finished OPD visit has medicines waiting: everyone who can dispense is told. Primitive payload, no patient name.
  async onPharmacyRxReady(ctx: AuthedContext, e: { visitId: string; patientId: string; medicineCount: number; branchId: string; hospitalId: string }, tx: Db) {
    const pharmacists = await usersService.idsWithPermission(ctx, e.branchId, 'pharmacy.dispense', tx);
    await deliver(
      ctx,
      {
        kind: 'PHARMACY_RX_READY',
        recipients: pharmacists,
        entityId: e.visitId,
        patientId: e.patientId,
        branchId: e.branchId,
        hospitalId: e.hospitalId,
        skipActor: true,
        message: () => ({ title: 'Prescription ready to dispense', body: `${e.medicineCount} medicine${e.medicineCount === 1 ? '' : 's'} waiting at the pharmacy.`, link: '/pharmacy/dispense' }),
      },
      tx,
    );
  },

  async onInventoryStockLow(ctx: AuthedContext, e: InventoryStockLowEvent, tx: Db) {
    const managers = await usersService.idsWithPermission(ctx, e.branchId, 'inventory.items.manage', tx);
    await deliver(
      ctx,
      {
        kind: 'INVENTORY_STOCK_LOW',
        recipients: managers,
        entityId: e.itemId,
        branchId: e.branchId,
        hospitalId: e.hospitalId,
        skipIfUnread: true,
        message: () => ({
          title: `Low stock: ${e.itemName}`,
          body: `${e.currentStock} left, reorder level ${e.reorderLevel}.`,
          link: `/inventory/items/${e.itemId}`,
        }),
      },
      tx,
    );
  },

  // A failed sterilisation load: CSSD staff must fetch back every set still out at a department.
  async onCssdLoadRecalled(ctx: AuthedContext, e: CssdLoadRecalledEvent, tx: Db) {
    const cssdStaff = await usersService.idsWithPermission(ctx, e.branchId, 'cssd.manage', tx);
    const out = e.issuedSets.length;
    await deliver(
      ctx,
      {
        kind: 'CSSD_RECALL',
        recipients: cssdStaff,
        entityId: e.cycleId,
        branchId: e.branchId,
        hospitalId: e.hospitalId,
        message: () => ({
          title: `Load recalled: ${e.cycleNumber}`,
          body: out > 0 ? `${e.setIds.length} sets need reprocessing; ${out} still out at a department: ${e.issuedSets.map((s) => s.code).join(', ')}.` : `${e.setIds.length} sets need reprocessing.`,
          link: `/cssd/cycles/${e.cycleId}`,
        }),
      },
      tx,
    );
  },

  // A bed left by a discharge or transfer waits for a terminal clean before the next patient can
  // have it: housekeeping supervisors are told, so the bed is not left dirty and unseen.
  async onBedReleased(ctx: AuthedContext, e: BedsBedReleasedEvent, tx: Db) {
    const supervisors = await usersService.idsWithPermission(ctx, e.branchId, 'housekeeping.manage', tx);
    await deliver(
      ctx,
      {
        kind: 'BED_TO_CLEAN',
        recipients: supervisors,
        entityId: e.bedId,
        branchId: e.branchId,
        hospitalId: e.hospitalId,
        skipActor: true,
        skipIfUnread: true,
        message: () => ({ title: 'Bed to clean', body: 'A patient has left a bed. Clean it so it can be given to the next patient.', link: '/housekeeping' }),
      },
      tx,
    );
  },

  // A bag was issued on a blood request: whoever asked for it knows it is on its way to the ward.
  // The issue transaction claims the bag first, so this runs once per bag (and rolls back with it).
  async onBloodUnitIssued(ctx: AuthedContext, e: BloodbankUnitIssuedEvent, tx: Db) {
    if (!e.requestedBy) return;
    const readers = await holders(ctx, e.branchId, 'bloodbank.read', tx);
    await deliver(
      ctx,
      {
        kind: 'BLOOD_ISSUED',
        recipients: [e.requestedBy],
        entityId: e.unitId,
        patientId: e.patientId,
        branchId: e.branchId,
        hospitalId: e.hospitalId,
        skipActor: true,
        message: (userId) => ({
          title: `Blood issued: bag ${e.bagNumber}`,
          body: `Issued on request ${e.requestNumber}. Check the bag against the patient at the bedside before transfusing.`,
          link: readers.has(userId) ? `/bloodbank/requests/${e.requestId}` : null,
        }),
      },
      tx,
    );
  },

  // To the admitting doctor; without one, to everyone who can see inpatients.
  async onIpdPatientAdmitted(ctx: AuthedContext, e: IpdPatientAdmittedEvent, tx: Db) {
    const ipdReaders = await holders(ctx, e.branchId, 'ipd.read', tx);
    await deliver(
      ctx,
      {
        kind: 'IPD_ADMISSION',
        recipients: e.admittingDoctorId ? [e.admittingDoctorId] : [...ipdReaders],
        entityId: e.admissionId,
        patientId: e.patientId,
        branchId: e.branchId,
        hospitalId: e.hospitalId,
        skipActor: true,
        message: (userId) =>
          ipdReaders.has(userId)
            ? { title: 'New admission', body: 'A patient has been admitted to a ward bed.', link: `/ipd/${e.admissionId}` }
            : { title: 'New admission', body: 'A patient has been admitted under your care.', link: null },
      },
      tx,
    );
  },
};
