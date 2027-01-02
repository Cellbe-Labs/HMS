import { auditService } from '../../audit/index.ts';
import { businessRule, notFound } from '../../common/errors.ts';
import { publish } from '../../common/events.ts';
import { assertVersion, staleRecord } from '../../common/optimistic-lock.ts';
import { toPage } from '../../common/pagination.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { prisma } from '../../database/client.ts';
import type { Prisma } from '../../database/generated/client.ts';
import { usersService } from '../auth/index.ts';
import { patientsService } from '../patients/index.ts';
import { settingsService } from '../settings/index.ts';
import { pharmacyRepository as repo } from './pharmacy.repository.ts';
import { addDays, assertWitness, dayOf, hospitalToday, recordControlled, scope, stamp } from './pharmacy.shared.ts';
import { assertBatchSellable } from './pharmacy.stockguard.ts';
import { stockControlRepository as sc } from './pharmacy.stockcontrol.repository.ts';
import type {
  CreateCountBody,
  CreateRecallBody,
  CreateStoreBody,
  CreateTransferBody,
  EnterCountsBody,
  ListCountsQuery,
  ListRecallsQuery,
  ListTransfersQuery,
  NearExpiryQuery,
  NearExpiryRulesBody,
  UpdateStoreBody,
  WriteOffBody,
} from './pharmacy.stockcontrol.schemas.ts';

const MAIN_STORE = { id: null, code: 'MAIN', name: 'Main store', kind: 'MAIN' as const };
const DEFAULT_NEAR_EXPIRY_DAYS = 30;
const asDate = (day: string) => new Date(`${day}T00:00:00.000Z`);
const iso = (d: Date | null) => (d ? d.toISOString() : null);

async function storeLabels(ctx: AuthedContext) {
  const stores = await sc.listStores(ctx.user.branchId);
  const names = new Map<string | null, string>([[null, MAIN_STORE.name]]);
  for (const s of stores) names.set(s.id, s.name);
  return names;
}

// A store of this branch that can take stock, or null for the main store.
async function assertStore(ctx: AuthedContext, storeId: string | null) {
  if (storeId === null) return;
  const store = await sc.findStore(ctx.user.branchId, storeId);
  if (!store || !store.isActive) throw businessRule('INVALID_STORE', 'Choose an active store.');
}

export const stockControlService = {
  // ---- Batch hold and recall -------------------------------------------------------------

  async holdBatch(ctx: AuthedContext, batchId: string, reason: string) {
    const batch = await sc.batchWithMedicine(ctx.user.branchId, batchId);
    if (!batch) throw notFound('Batch');
    if (batch.status !== 'ACTIVE') throw businessRule('BATCH_NOT_ACTIVE', `Batch ${batch.batchNumber} is already ${batch.status === 'RECALLED' ? 'recalled' : 'on hold'}.`);
    await prisma.$transaction(async (tx) => {
      await sc.setBatchStatus(ctx.user.branchId, batchId, 'QUARANTINED', reason, ctx.user.id, tx);
      await auditService.record(ctx, { action: 'update', entity: 'pharmacy_batch', entityId: batchId, summary: `Put batch ${batch.batchNumber} of ${batch.medicine.name} on hold: ${reason}` }, tx);
    });
    return { id: batchId, status: 'QUARANTINED' as const };
  },

  async releaseBatch(ctx: AuthedContext, batchId: string, note: string | null) {
    const batch = await sc.batchWithMedicine(ctx.user.branchId, batchId);
    if (!batch) throw notFound('Batch');
    if (batch.status === 'RECALLED') throw businessRule('BATCH_RECALLED', 'A recalled batch cannot be put back on sale.');
    if (batch.status === 'ACTIVE') throw businessRule('BATCH_NOT_ON_HOLD', `Batch ${batch.batchNumber} is not on hold.`);
    await prisma.$transaction(async (tx) => {
      await sc.setBatchStatus(ctx.user.branchId, batchId, 'ACTIVE', null, ctx.user.id, tx);
      await auditService.record(ctx, { action: 'update', entity: 'pharmacy_batch', entityId: batchId, summary: `Released batch ${batch.batchNumber} of ${batch.medicine.name} from hold${note ? `: ${note}` : ''}` }, tx);
    });
    return { id: batchId, status: 'ACTIVE' as const };
  },

  async createRecall(ctx: AuthedContext, input: CreateRecallBody) {
    const batch = await sc.batchWithMedicine(ctx.user.branchId, input.batchId);
    if (!batch) throw notFound('Batch');
    if (batch.status === 'RECALLED') throw businessRule('BATCH_RECALLED', `Batch ${batch.batchNumber} is already recalled.`);
    const recall = await prisma.$transaction(async (tx) => {
      const recallNumber = await settingsService.nextId(ctx, 'pharmacy_recall', tx);
      const row = await sc.createRecall(
        {
          ...scope(ctx),
          ...stamp(ctx),
          recallNumber,
          batchId: batch.id,
          medicineId: batch.medicineId,
          medicineName: batch.medicine.name,
          batchNumber: batch.batchNumber,
          expiryDate: batch.expiryDate,
          source: input.source,
          reason: input.reason,
          recallDate: asDate(input.recallDate),
          noticeText: input.noticeText,
          supplierName: input.supplierName,
          quantityAtRecall: batch.quantity,
        },
        tx,
      );
      await sc.setBatchStatus(ctx.user.branchId, batch.id, 'RECALLED', input.reason, ctx.user.id, tx);
      await auditService.record(ctx, { action: 'create', entity: 'pharmacy_recall', entityId: row.id, summary: `Recalled batch ${batch.batchNumber} of ${batch.medicine.name} (${input.source.toLowerCase()}): ${input.reason}` }, tx);
      return row;
    });
    return this.recallDetail(ctx, recall.id);
  },

  async listRecalls(ctx: AuthedContext, query: ListRecallsQuery) {
    const { rows, total } = await sc.listRecalls(ctx.user.branchId, query);
    const data = rows.map((r) => ({
      id: r.id,
      recallNumber: r.recallNumber,
      batchId: r.batchId,
      medicineName: r.medicineName,
      batchNumber: r.batchNumber,
      source: r.source,
      reason: r.reason,
      recallDate: dayOf(r.recallDate),
      quantityAtRecall: r.quantityAtRecall,
    }));
    return toPage(data, total, query);
  },

  // The recall with where the batch went: each sale or dispense with the patient and quantity, and
  // how much is still in the hospital. Phone numbers are on the contact list, which is audited.
  async recallDetail(ctx: AuthedContext, id: string) {
    const recall = await sc.findRecall(ctx.user.branchId, id);
    if (!recall) throw notFound('Recall');
    const [batch, lines, returned] = await Promise.all([
      repo.findBatchById(ctx.user.branchId, recall.batchId),
      sc.saleLinesOfBatch(ctx.user.branchId, recall.batchId),
      sc.returnedQuantityBySaleLine(ctx.user.branchId, recall.batchId),
    ]);
    const patients = await patientsService.briefs(ctx, lines.map((l) => l.sale.patientId).filter((x): x is string => Boolean(x)));
    const trace = lines.map((l) => {
      const p = l.sale.patientId ? patients.get(l.sale.patientId) : null;
      return {
        saleId: l.sale.id,
        saleNumber: l.sale.saleNumber,
        date: l.sale.createdAt.toISOString(),
        patientId: l.sale.patientId,
        patientName: p?.fullName ?? null,
        uhid: p?.mrn ?? null,
        quantity: l.quantity,
        returnedQuantity: returned.get(l.id) ?? 0,
      };
    });
    return {
      id: recall.id,
      recallNumber: recall.recallNumber,
      batchId: recall.batchId,
      medicineId: recall.medicineId,
      medicineName: recall.medicineName,
      batchNumber: recall.batchNumber,
      expiryDate: dayOf(recall.expiryDate),
      source: recall.source,
      reason: recall.reason,
      recallDate: dayOf(recall.recallDate),
      supplierName: recall.supplierName,
      noticeText: recall.noticeText,
      quantityAtRecall: recall.quantityAtRecall,
      quantityInHospital: batch?.quantity ?? 0,
      quantitySold: trace.reduce((s, t) => s + t.quantity - t.returnedQuantity, 0),
      patientCount: new Set(trace.map((t) => t.patientId).filter(Boolean)).size,
      trace,
    };
  },

  // Patients to contact, with phone numbers. Each patient is audited as a read of their record.
  async recallPatients(ctx: AuthedContext, id: string) {
    const detail = await this.recallDetail(ctx, id);
    const netByPatient = new Map<string, number>();
    for (const t of detail.trace) {
      if (t.patientId) netByPatient.set(t.patientId, (netByPatient.get(t.patientId) ?? 0) + t.quantity - t.returnedQuantity);
    }
    const out = [];
    for (const [patientId, quantity] of netByPatient) {
      if (quantity <= 0) continue;
      const p = await patientsService.brief(ctx, patientId).catch(() => null);
      await auditService.record(ctx, { action: 'read', entity: 'pharmacy_recall', entityId: id, patientId, summary: `Viewed the patient contact list of recall ${detail.recallNumber}` });
      const last = detail.trace.find((t) => t.patientId === patientId);
      out.push({ patientId, patientName: p?.fullName ?? last?.patientName ?? null, uhid: p?.mrn ?? last?.uhid ?? null, phone: p?.phone ?? null, quantity, lastSaleDate: last?.date ?? null });
    }
    return out;
  },

  // ---- Stores -----------------------------------------------------------------------------

  async listStores(ctx: AuthedContext) {
    const [stores, totals] = await Promise.all([sc.listStores(ctx.user.branchId), sc.stockValueByStore(ctx.user.branchId)]);
    const byStore = new Map(totals.map((t) => [t.store_id, t]));
    const shape = (s: { id: string | null; code: string; name: string; kind: string; isActive?: boolean; version?: number }) => {
      const t = byStore.get(s.id);
      return { id: s.id, code: s.code, name: s.name, kind: s.kind, isActive: s.isActive ?? true, version: s.version ?? 0, batchCount: Number(t?.batches ?? 0), unitCount: Number(t?.units ?? 0), costValueMinor: Number(t?.cost ?? 0) };
    };
    return [shape(MAIN_STORE), ...stores.map(shape)];
  },

  async createStore(ctx: AuthedContext, input: CreateStoreBody) {
    const code = input.code.toUpperCase();
    if (code === MAIN_STORE.code || (await sc.findStoreByCode(ctx.user.branchId, code))) throw businessRule('STORE_CODE_TAKEN', `A store with the code ${code} already exists.`);
    await prisma.$transaction(async (tx) => {
      const row = await sc.createStore({ ...scope(ctx), ...stamp(ctx), code, name: input.name, kind: input.kind }, tx);
      await auditService.record(ctx, { action: 'create', entity: 'pharmacy_store', entityId: row.id, summary: `Added pharmacy store ${row.name} (${code})` }, tx);
    });
    return this.listStores(ctx);
  },

  async updateStore(ctx: AuthedContext, id: string, input: UpdateStoreBody) {
    const store = await sc.findStore(ctx.user.branchId, id);
    if (!store) throw notFound('Store');
    assertVersion('store', store, input.version);
    const { version: expected, ...changes } = input;
    await prisma.$transaction(async (tx) => {
      if (!(await sc.updateStore(id, expected, { ...changes, updatedBy: ctx.user.id }, tx))) throw staleRecord('store');
      await auditService.record(ctx, { action: 'update', entity: 'pharmacy_store', entityId: id, summary: `Changed pharmacy store ${store.name}` }, tx);
    });
    return this.listStores(ctx);
  },

  // ---- Physical stock count ---------------------------------------------------------------

  async createCount(ctx: AuthedContext, input: CreateCountBody) {
    await assertStore(ctx, input.storeId);
    const batches = await sc.batchesForCount(ctx.user.branchId, [input.storeId]);
    if (batches.length === 0) throw businessRule('NOTHING_TO_COUNT', 'There is no stock in this store to count.');
    if (batches.length > 2000) throw businessRule('TOO_MANY_BATCHES', 'This store has more than 2000 batches. Count it in parts by moving stock to another store first.');
    const count = await prisma.$transaction(async (tx) => {
      const countNumber = await settingsService.nextId(ctx, 'pharmacy_stock_count', tx);
      const row = await sc.createCount(
        { ...scope(ctx), ...stamp(ctx), countNumber, storeId: input.storeId, note: input.note },
        batches.map((b) => ({
          hospitalId: ctx.user.hospitalId,
          branchId: ctx.user.branchId,
          medicineId: b.medicineId,
          batchId: b.id,
          medicineName: b.medicine.name,
          medicineCode: b.medicine.code,
          batchNumber: b.batchNumber,
          expiryDate: b.expiryDate,
          systemQuantity: b.quantity,
          unitCostMinor: b.unitCostMinor,
        })),
        tx,
      );
      await auditService.record(ctx, { action: 'create', entity: 'pharmacy_stock_count', entityId: row.id, summary: `Started stock count ${countNumber} (${batches.length} batches)` }, tx);
      return row;
    });
    return this.getCount(ctx, count.id);
  },

  async listCounts(ctx: AuthedContext, query: ListCountsQuery) {
    const [{ rows, total }, labels] = await Promise.all([sc.listCounts(ctx.user.branchId, query), storeLabels(ctx)]);
    const data = rows.map((c) => ({ id: c.id, countNumber: c.countNumber, storeId: c.storeId, storeName: labels.get(c.storeId) ?? null, status: c.status, lineCount: c._count.lines, createdAt: c.createdAt.toISOString(), approvedAt: iso(c.approvedAt) }));
    return toPage(data, total, query);
  },

  // The sheet with each line's variance, and the totals at cost.
  async getCount(ctx: AuthedContext, id: string) {
    const [count, labels] = await Promise.all([sc.findCount(ctx.user.branchId, id), storeLabels(ctx)]);
    if (!count) throw notFound('Stock count');
    const names = await usersService.names(ctx, [count.submittedBy, count.approvedBy]);
    let counted = 0;
    let shortage = 0;
    let surplus = 0;
    const lines = count.lines.map((l) => {
      const variance = l.countedQuantity === null ? null : l.countedQuantity - l.systemQuantity;
      const varianceValueMinor = variance === null ? null : variance * l.unitCostMinor;
      if (variance !== null) {
        counted += 1;
        if (variance < 0) shortage += -varianceValueMinor!;
        else surplus += varianceValueMinor!;
      }
      return { id: l.id, medicineId: l.medicineId, medicineName: l.medicineName, medicineCode: l.medicineCode, batchId: l.batchId, batchNumber: l.batchNumber, expiryDate: dayOf(l.expiryDate), systemQuantity: l.systemQuantity, countedQuantity: l.countedQuantity, unitCostMinor: l.unitCostMinor, variance, varianceValueMinor };
    });
    return {
      id: count.id,
      countNumber: count.countNumber,
      storeId: count.storeId,
      storeName: labels.get(count.storeId) ?? null,
      status: count.status,
      note: count.note,
      version: count.version,
      createdAt: count.createdAt.toISOString(),
      submittedAt: iso(count.submittedAt),
      submittedByName: count.submittedBy ? (names.get(count.submittedBy) ?? null) : null,
      approvedAt: iso(count.approvedAt),
      approvedByName: count.approvedBy ? (names.get(count.approvedBy) ?? null) : null,
      summary: { lineCount: lines.length, countedLines: counted, shortageValueMinor: shortage, surplusValueMinor: surplus, netVarianceValueMinor: surplus - shortage },
      lines,
    };
  },

  async enterCounts(ctx: AuthedContext, id: string, input: EnterCountsBody) {
    const count = await sc.findCount(ctx.user.branchId, id);
    if (!count) throw notFound('Stock count');
    if (count.status !== 'DRAFT' && count.status !== 'COUNTING') throw businessRule('COUNT_LOCKED', `Count ${count.countNumber} has been submitted, so quantities can no longer change.`);
    assertVersion('stock count', count, input.version);
    await prisma.$transaction(async (tx) => {
      if (!(await sc.claimCount(id, input.version, ['DRAFT', 'COUNTING'], { status: 'COUNTING', updatedBy: ctx.user.id }, tx))) throw staleRecord('stock count');
      for (const line of input.lines) {
        if (!(await sc.setCountedQuantity(line.lineId, id, line.countedQuantity, tx))) throw businessRule('INVALID_COUNT_LINE', 'One of the lines is not on this count sheet.');
      }
    });
    return this.getCount(ctx, id);
  },

  async submitCount(ctx: AuthedContext, id: string, expected: number) {
    const count = await sc.findCount(ctx.user.branchId, id);
    if (!count) throw notFound('Stock count');
    if (count.status !== 'DRAFT' && count.status !== 'COUNTING') throw businessRule('COUNT_LOCKED', `Count ${count.countNumber} has already been submitted.`);
    assertVersion('stock count', count, expected);
    if (!count.lines.some((l) => l.countedQuantity !== null)) throw businessRule('NOTHING_COUNTED', 'Enter at least one counted quantity before submitting.');
    await prisma.$transaction(async (tx) => {
      if (!(await sc.claimCount(id, expected, ['DRAFT', 'COUNTING'], { status: 'SUBMITTED', submittedAt: new Date(), submittedBy: ctx.user.id, updatedBy: ctx.user.id }, tx))) throw staleRecord('stock count');
      await auditService.record(ctx, { action: 'update', entity: 'pharmacy_stock_count', entityId: id, summary: `Submitted stock count ${count.countNumber}` }, tx);
    });
    return this.getCount(ctx, id);
  },

  // Approval corrects the stock: each counted line that differs gets a COUNT adjustment and a
  // movement (and a register row for a scheduled drug). Lines not counted are left alone.
  async approveCount(ctx: AuthedContext, id: string, expected: number) {
    const count = await sc.findCount(ctx.user.branchId, id);
    if (!count) throw notFound('Stock count');
    if (count.status !== 'SUBMITTED') throw businessRule('COUNT_NOT_SUBMITTED', `Count ${count.countNumber} is not waiting for approval.`);
    // Four eyes: whoever counted the stock cannot approve the correction.
    if (count.submittedBy === ctx.user.id || count.createdBy === ctx.user.id) throw businessRule('SAME_PERSON_APPROVE', 'You counted this stock. Someone else must approve the count.');
    assertVersion('stock count', count, expected);
    await prisma.$transaction(async (tx) => {
      if (!(await sc.claimCount(id, expected, ['SUBMITTED'], { status: 'APPROVED', approvedAt: new Date(), approvedBy: ctx.user.id, updatedBy: ctx.user.id }, tx))) throw staleRecord('stock count');
      let changed = 0;
      for (const line of count.lines) {
        if (line.countedQuantity === null) continue;
        const batch = await sc.batchWithMedicine(ctx.user.branchId, line.batchId, tx);
        if (!batch) continue;
        const delta = line.countedQuantity - batch.quantity;
        if (delta === 0) continue;
        const adjustmentNumber = await settingsService.nextId(ctx, 'pharmacy_adjustment', tx);
        const adj = await repo.createAdjustment(
          { ...scope(ctx), ...stamp(ctx), adjustmentNumber, medicineId: batch.medicineId, batchId: batch.id, kind: 'COUNT', reason: `Stock count ${count.countNumber}`, quantityChange: line.countedQuantity, note: null },
          tx,
        );
        const total = await repo.changeStock(batch.medicineId, batch.id, delta, tx);
        if (total === null) throw businessRule('INSUFFICIENT_STOCK', `Stock of ${batch.medicine.name} changed during approval. Try again.`);
        const note = `COUNT: Stock count ${count.countNumber}`;
        await repo.createMovement({ ...scope(ctx), medicineId: batch.medicineId, batchId: batch.id, type: 'ADJUSTMENT', quantity: delta, balanceAfter: total, referenceId: adj.id, referenceNumber: adjustmentNumber, note, createdBy: ctx.user.id }, tx);
        await recordControlled(ctx, batch.medicine, batch.id, { entryType: 'ADJUSTMENT', quantity: delta, referenceId: adj.id, referenceNumber: adjustmentNumber, note }, tx);
        changed += 1;
      }
      await auditService.record(ctx, { action: 'update', entity: 'pharmacy_stock_count', entityId: id, summary: `Approved stock count ${count.countNumber}; ${changed} batches corrected` }, tx);
    });
    return this.getCount(ctx, id);
  },

  // ---- Transfers --------------------------------------------------------------------------

  async createTransfer(ctx: AuthedContext, input: CreateTransferBody) {
    await Promise.all([assertStore(ctx, input.fromStoreId), assertStore(ctx, input.toStoreId)]);
    if (new Set(input.lines.map((l) => l.batchId)).size !== input.lines.length) throw businessRule('DUPLICATE_BATCH', 'List each batch once.');
    const lines: Prisma.PharmacyTransferLineUncheckedCreateWithoutTransferInput[] = [];
    for (const l of input.lines) {
      const batch = await sc.batchWithMedicine(ctx.user.branchId, l.batchId);
      if (!batch) throw businessRule('INVALID_BATCH', 'One of the batches was not found.');
      if ((batch.storeId ?? null) !== input.fromStoreId) throw businessRule('BATCH_NOT_IN_STORE', `Batch ${batch.batchNumber} of ${batch.medicine.name} is not in the sending store.`);
      assertBatchSellable(batch, batch.medicine.name);
      if (batch.quantity < l.quantity) throw businessRule('INSUFFICIENT_BATCH_STOCK', `Batch ${batch.batchNumber} of ${batch.medicine.name} has only ${batch.quantity} units.`);
      lines.push({ hospitalId: ctx.user.hospitalId, branchId: ctx.user.branchId, medicineId: batch.medicineId, batchId: batch.id, medicineName: batch.medicine.name, batchNumber: batch.batchNumber, expiryDate: batch.expiryDate, quantity: l.quantity });
    }
    const row = await prisma.$transaction(async (tx) => {
      const transferNumber = await settingsService.nextId(ctx, 'pharmacy_transfer', tx);
      const t = await sc.createTransfer({ ...scope(ctx), ...stamp(ctx), transferNumber, fromStoreId: input.fromStoreId, toStoreId: input.toStoreId, note: input.note }, lines, tx);
      await auditService.record(ctx, { action: 'create', entity: 'pharmacy_transfer', entityId: t.id, summary: `Requested stock transfer ${transferNumber} (${lines.length} lines)` }, tx);
      return t;
    });
    return this.getTransfer(ctx, row.id);
  },

  async listTransfers(ctx: AuthedContext, query: ListTransfersQuery) {
    const [{ rows, total }, labels] = await Promise.all([sc.listTransfers(ctx.user.branchId, query), storeLabels(ctx)]);
    const data = rows.map((t) => ({ id: t.id, transferNumber: t.transferNumber, fromStoreName: labels.get(t.fromStoreId) ?? null, toStoreName: labels.get(t.toStoreId) ?? null, status: t.status, lineCount: t._count.lines, createdAt: t.createdAt.toISOString() }));
    return toPage(data, total, query);
  },

  async getTransfer(ctx: AuthedContext, id: string) {
    const [t, labels] = await Promise.all([sc.findTransfer(ctx.user.branchId, id), storeLabels(ctx)]);
    if (!t) throw notFound('Transfer');
    const names = await usersService.names(ctx, [t.createdBy, t.issuedBy, t.receivedBy]);
    const by = (u: string | null) => (u ? (names.get(u) ?? null) : null);
    return {
      id: t.id,
      transferNumber: t.transferNumber,
      fromStoreId: t.fromStoreId,
      fromStoreName: labels.get(t.fromStoreId) ?? null,
      toStoreId: t.toStoreId,
      toStoreName: labels.get(t.toStoreId) ?? null,
      status: t.status,
      note: t.note,
      version: t.version,
      createdAt: t.createdAt.toISOString(),
      createdByName: by(t.createdBy),
      issuedAt: iso(t.issuedAt),
      issuedByName: by(t.issuedBy),
      receivedAt: iso(t.receivedAt),
      receivedByName: by(t.receivedBy),
      lines: t.lines.map((l) => ({ id: l.id, medicineId: l.medicineId, medicineName: l.medicineName, batchId: l.batchId, batchNumber: l.batchNumber, expiryDate: dayOf(l.expiryDate), quantity: l.quantity })),
    };
  },

  // Issue: the units leave the sending store and are in transit.
  async issueTransfer(ctx: AuthedContext, id: string, expected: number) {
    const t = await sc.findTransfer(ctx.user.branchId, id);
    if (!t) throw notFound('Transfer');
    if (t.status !== 'REQUESTED') throw businessRule('TRANSFER_NOT_REQUESTED', `Transfer ${t.transferNumber} has already been ${t.status === 'CANCELLED' ? 'cancelled' : 'issued'}.`);
    assertVersion('transfer', t, expected);
    await prisma.$transaction(async (tx) => {
      if (!(await sc.claimTransfer(id, expected, 'REQUESTED', { status: 'IN_TRANSIT', issuedAt: new Date(), issuedBy: ctx.user.id, updatedBy: ctx.user.id }, tx))) throw staleRecord('transfer');
      for (const line of t.lines) {
        const batch = await sc.batchWithMedicine(ctx.user.branchId, line.batchId, tx);
        if (batch) assertBatchSellable(batch, line.medicineName);
        if (!(await sc.takeFromBatch(line.batchId, line.quantity, tx))) throw businessRule('INSUFFICIENT_BATCH_STOCK', `Not enough of batch ${line.batchNumber} of ${line.medicineName} is left to send ${line.quantity}.`);
        const medicine = await repo.findMedicineById(ctx.user.branchId, line.medicineId, tx);
        await repo.createMovement({ ...scope(ctx), medicineId: line.medicineId, batchId: line.batchId, type: 'TRANSFER', quantity: -line.quantity, balanceAfter: medicine?.quantityOnHand ?? 0, referenceId: t.id, referenceNumber: t.transferNumber, note: 'Transfer out, in transit', createdBy: ctx.user.id }, tx);
      }
      await auditService.record(ctx, { action: 'update', entity: 'pharmacy_transfer', entityId: id, summary: `Issued stock transfer ${t.transferNumber}` }, tx);
    });
    return this.getTransfer(ctx, id);
  },

  // Receive: the units go into the receiving store's batch of the same number and expiry.
  async receiveTransfer(ctx: AuthedContext, id: string, expected: number) {
    const t = await sc.findTransfer(ctx.user.branchId, id);
    if (!t) throw notFound('Transfer');
    if (t.status !== 'IN_TRANSIT') throw businessRule('TRANSFER_NOT_IN_TRANSIT', `Transfer ${t.transferNumber} is not in transit.`);
    assertVersion('transfer', t, expected);
    await prisma.$transaction(async (tx) => {
      if (!(await sc.claimTransfer(id, expected, 'IN_TRANSIT', { status: 'RECEIVED', receivedAt: new Date(), receivedBy: ctx.user.id, updatedBy: ctx.user.id }, tx))) throw staleRecord('transfer');
      for (const line of t.lines) {
        const source = await sc.batchWithMedicine(ctx.user.branchId, line.batchId, tx);
        if (!source) throw businessRule('INVALID_BATCH', 'A batch on this transfer no longer exists.');
        const destBatchId = await sc.putIntoStore({ ...source, hospitalId: ctx.user.hospitalId }, t.toStoreId, line.quantity, ctx.user.id, tx);
        const medicine = await repo.findMedicineById(ctx.user.branchId, line.medicineId, tx);
        await repo.createMovement({ ...scope(ctx), medicineId: line.medicineId, batchId: destBatchId, type: 'TRANSFER', quantity: line.quantity, balanceAfter: medicine?.quantityOnHand ?? 0, referenceId: t.id, referenceNumber: t.transferNumber, note: 'Transfer in, received', createdBy: ctx.user.id }, tx);
      }
      await auditService.record(ctx, { action: 'update', entity: 'pharmacy_transfer', entityId: id, summary: `Received stock transfer ${t.transferNumber}` }, tx);
    });
    return this.getTransfer(ctx, id);
  },

  async cancelTransfer(ctx: AuthedContext, id: string, expected: number) {
    const t = await sc.findTransfer(ctx.user.branchId, id);
    if (!t) throw notFound('Transfer');
    if (t.status !== 'REQUESTED') throw businessRule('TRANSFER_NOT_REQUESTED', `Only a transfer not yet issued can be cancelled.`);
    assertVersion('transfer', t, expected);
    await prisma.$transaction(async (tx) => {
      if (!(await sc.claimTransfer(id, expected, 'REQUESTED', { status: 'CANCELLED', updatedBy: ctx.user.id }, tx))) throw staleRecord('transfer');
      await auditService.record(ctx, { action: 'update', entity: 'pharmacy_transfer', entityId: id, summary: `Cancelled stock transfer ${t.transferNumber}` }, tx);
    });
    return this.getTransfer(ctx, id);
  },

  // ---- Near expiry ------------------------------------------------------------------------

  async nearExpiryRules(ctx: AuthedContext) {
    const rules = await sc.listRules(ctx.user.branchId);
    return { defaultDays: rules.find((r) => r.category === '')?.days ?? DEFAULT_NEAR_EXPIRY_DAYS, rules: rules.map((r) => ({ category: r.category, days: r.days })) };
  },

  async saveNearExpiryRules(ctx: AuthedContext, input: NearExpiryRulesBody) {
    const seen = new Set(input.rules.map((r) => r.category));
    if (seen.size !== input.rules.length) throw businessRule('DUPLICATE_CATEGORY', 'Each category can have one window.');
    await prisma.$transaction(async (tx) => {
      await sc.replaceRules(ctx.user.branchId, ctx.user.hospitalId, ctx.user.id, input.rules, tx);
      await auditService.record(ctx, { action: 'update', entity: 'pharmacy_near_expiry_rule', entityId: ctx.user.branchId, summary: `Set near-expiry windows (${input.rules.length} rules)` }, tx);
    });
    return this.nearExpiryRules(ctx);
  },

  // The near-expiry list. Opening it also sends the day's PharmacyNearExpiry alert, once per batch
  // per day, for the soonest-expiring batches of the first page.
  async nearExpiry(ctx: AuthedContext, query: NearExpiryQuery) {
    const { day, date: today } = await hospitalToday(ctx);
    const { defaultDays, rules } = await this.nearExpiryRules(ctx);
    const { rows, total, costValueMinor } = await sc.nearExpiryBatches(
      ctx.user.branchId,
      { today, view: query.view, rules, defaultUntil: addDays(today, defaultDays), untilFor: (d) => addDays(today, d), markedDown: query.markedDown },
      query,
    );
    if (query.view === 'near' && query.page === 1 && !query.search && rows.length > 0) {
      await prisma.$transaction(async (tx) => {
        const fresh = new Set(await sc.claimNoticeDay(ctx.user.branchId, ctx.user.hospitalId, day, rows.map((b) => b.id), tx));
        for (const b of rows.filter((r) => fresh.has(r.id))) {
          await publish(ctx, { name: 'PharmacyNearExpiry', batchId: b.id, medicineId: b.medicineId, medicineName: b.medicine.name, batchNumber: b.batchNumber, expiryDate: dayOf(b.expiryDate), quantity: b.quantity, runBatchCount: fresh.size, branchId: ctx.user.branchId, hospitalId: ctx.user.hospitalId }, tx);
        }
      });
    }
    const labels = await storeLabels(ctx);
    const data = rows.map((b) => ({
      id: b.id,
      medicineId: b.medicineId,
      medicineName: b.medicine.name,
      medicineCode: b.medicine.code,
      category: b.medicine.category,
      schedule: b.medicine.schedule,
      batchNumber: b.batchNumber,
      expiryDate: dayOf(b.expiryDate),
      daysToExpiry: Math.round((b.expiryDate.getTime() - today.getTime()) / 86_400_000),
      quantity: b.quantity,
      unitCostMinor: b.unitCostMinor,
      costValueMinor: b.quantity * b.unitCostMinor,
      sellingPriceMinor: b.medicine.priceMinor,
      markdownPercent: b.markdownPercent,
      markedDownPriceMinor: Math.round((b.medicine.priceMinor * (100 - b.markdownPercent)) / 100),
      status: b.status,
      storeName: labels.get(b.storeId) ?? null,
      isExpired: b.expiryDate < today,
    }));
    return { ...toPage(data, total, query), summary: { view: query.view, defaultDays, costValueMinor } };
  },

  // Percent off the selling price for one batch. The sale flow reads markdownPercent; applying it is its job.
  async setMarkdown(ctx: AuthedContext, batchId: string, percent: number) {
    const batch = await sc.batchWithMedicine(ctx.user.branchId, batchId);
    if (!batch) throw notFound('Batch');
    await prisma.$transaction(async (tx) => {
      await sc.setMarkdown(ctx.user.branchId, batchId, percent, ctx.user.id, tx);
      await auditService.record(ctx, { action: 'update', entity: 'pharmacy_batch', entityId: batchId, summary: `Set ${percent}% markdown on batch ${batch.batchNumber} of ${batch.medicine.name}` }, tx);
    });
    return { id: batchId, markdownPercent: percent };
  },

  // Expired stock written off in one go. A scheduled drug needs a witness, and each batch gets
  // an adjustment, a movement and a register row, all or none.
  async writeOffExpired(ctx: AuthedContext, input: WriteOffBody) {
    const { date: today } = await hospitalToday(ctx);
    const ids = [...new Set(input.batchIds)];
    const result = await prisma.$transaction(async (tx) => {
      const batches = await sc.expiredBatches(ctx.user.branchId, ids, today, tx);
      if (batches.length !== ids.length) throw businessRule('NOT_EXPIRED', 'Only batches that have expired and still hold stock can be written off.');
      if (batches.some((b) => b.medicine.schedule)) await assertWitness(ctx, input.witnessId);
      let units = 0;
      let value = 0;
      for (const b of batches) {
        const qty = b.quantity;
        const adjustmentNumber = await settingsService.nextId(ctx, 'pharmacy_adjustment', tx);
        const witnessId = b.medicine.schedule ? input.witnessId : null;
        const adj = await repo.createAdjustment({ ...scope(ctx), ...stamp(ctx), adjustmentNumber, medicineId: b.medicineId, batchId: b.id, kind: 'WRITE_OFF_EXPIRED', reason: input.reason, quantityChange: -qty, note: null, witnessId }, tx);
        const total = await repo.changeStock(b.medicineId, b.id, -qty, tx);
        if (total === null) throw businessRule('INSUFFICIENT_STOCK', `Stock of ${b.medicine.name} changed while writing off. Try again.`);
        const note = `WRITE_OFF_EXPIRED: ${input.reason}`;
        await repo.createMovement({ ...scope(ctx), medicineId: b.medicineId, batchId: b.id, type: 'ADJUSTMENT', quantity: -qty, balanceAfter: total, referenceId: adj.id, referenceNumber: adjustmentNumber, note, createdBy: ctx.user.id }, tx);
        await recordControlled(ctx, b.medicine, b.id, { entryType: 'ADJUSTMENT', quantity: -qty, referenceId: adj.id, referenceNumber: adjustmentNumber, witnessId, note }, tx);
        units += qty;
        value += qty * b.unitCostMinor;
      }
      await auditService.record(ctx, { action: 'create', entity: 'pharmacy_adjustment', entityId: batches[0]!.id, summary: `Wrote off ${batches.length} expired batches (${units} units, ₹${(value / 100).toFixed(2)} at cost): ${input.reason}` }, tx);
      return { batchCount: batches.length, unitCount: units, costValueMinor: value };
    });
    return result;
  },
};
