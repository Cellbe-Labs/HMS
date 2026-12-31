import { auditService, diffChanges } from '../../audit/index.ts';
import { conflict, notFound } from '../../common/errors.ts';
import { assertVersion } from '../../common/optimistic-lock.ts';
import { toPage } from '../../common/pagination.ts';
import { dayRangeIn } from '../../common/time-zone.ts';
import { prisma, type Db } from '../../database/client.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { pharmacyRepository as repo } from './pharmacy.repository.ts';
import { pricingRepository as pricing } from './pharmacy.pricing.repository.ts';
import { masterDetail, masterSummary } from './pharmacy.master.ts';
import { stamp, scope, hospitalToday, expiryState } from './pharmacy.shared.ts';
import type { Schedule } from './pharmacy.shared.ts';
import type { CreateMedicineBody, ListBatchesQuery, ListMedicinesQuery, UpdateMedicineBody } from './pharmacy.schemas.ts';

type PriceRow = { id: string; priceMinor: number; taxPercent: number; hsnCode: string | null };

// A medicine's barcode is unique in the hospital; a clear error beats a database constraint failure.
export async function assertBarcodeFree(ctx: AuthedContext, barcode: string | null | undefined, exceptId?: string, db: Db = prisma) {
  if (!barcode) return;
  const other = await pricing.findMedicineByBarcode(ctx.user.hospitalId, barcode, db);
  if (other && other.id !== exceptId) throw conflict(`Barcode '${barcode}' already belongs to ${other.name} (${other.code}). A barcode can be on one medicine only.`, { code: 'BARCODE_IN_USE', medicineId: other.id });
}

// One history row for each of price, GST rate and HSN code that changed.
export function priceChangeRows(ctx: AuthedContext, before: PriceRow, after: PriceRow, reason: string | null) {
  const fields = ['priceMinor', 'taxPercent', 'hsnCode'] as const;
  return fields
    .filter((f) => before[f] !== after[f])
    .map((f) => ({
      hospitalId: ctx.user.hospitalId,
      branchId: ctx.user.branchId,
      medicineId: after.id,
      field: f,
      oldValue: before[f] === null ? null : String(before[f]),
      newValue: after[f] === null ? null : String(after[f]),
      reason,
      changedBy: ctx.user.id,
    }));
}

export const catalogService = {
  // ---- For reports (read-only aggregates, no patient data) ----

  // Completed sales and returns in [start, end), and what sold most.
  async salesSummary(ctx: AuthedContext, range: { start: Date; end: Date }, limit = 200) {
    const [totals, byMedicine] = await Promise.all([repo.salesTotals(ctx.user.branchId, range), repo.salesByMedicine(ctx.user.branchId, range, limit)]);
    const salesMinor = Number(totals.total);
    const returnsMinor = Number(totals.returns);
    return {
      saleCount: Number(totals.count),
      salesMinor,
      taxMinor: Number(totals.tax),
      returnsMinor,
      netMinor: salesMinor - returnsMinor,
      byMedicine: byMedicine.map((m) => ({ medicineId: m.medicineId, code: m.code, name: m.name, quantity: Number(m.quantity), totalMinor: Number(m.total) })),
    };
  },

  // Stock on hand now, at cost and MRP; `today` is the hospital's date, for what has expired.
  async stockValue(ctx: AuthedContext, today: string) {
    const row = await repo.stockValue(ctx.user.branchId, today);
    return { batchCount: Number(row.batches), costValueMinor: Number(row.cost ?? 0), mrpValueMinor: Number(row.mrp ?? 0), expiredCostValueMinor: Number(row.expired ?? 0) };
  },

  // For the accounts day-end: walk-in counter sales (taken at the counter, treated as cash) and
  // their returns, in [start, end). Sales for a patient are billed, so billing posts them.
  async counterSalesTotals(ctx: AuthedContext, range: { start: Date; end: Date }) {
    const { sales, returns } = await repo.counterSalesTotals(ctx.user.branchId, range);
    return { salesMinor: Number(sales.total ?? 0), salesTaxMinor: Number(sales.tax ?? 0), returnsMinor: Number(returns.total ?? 0), returnsTaxMinor: Number(returns.tax ?? 0) };
  },

  // For the accounts day-end: medicines received (owed to suppliers) and supplier credits, at cost.
  async supplierTotals(ctx: AuthedContext, range: { start: Date; end: Date }) {
    const t = await repo.supplierTotals(ctx.user.branchId, range);
    return { purchasesMinor: Number(t.purchases ?? 0), creditsMinor: Number(t.credits ?? 0) };
  },

  // ---- Overview -------------------------------------------------------------

  async getOverview(ctx: AuthedContext) {
    const { timezone, day, date } = await hospitalToday(ctx);
    const stats = await repo.overviewStats(ctx.user.branchId, date, dayRangeIn(timezone, day));
    // Money totals are a revenue report; the counter sees the counts it acts on.
    if (ctx.user.permissions.has('reports.revenue')) return stats;
    return { ...stats, totalStockValueMinor: null, todaySalesMinor: null };
  },

  // ---- Medicines ------------------------------------------------------------

  async listMedicines(ctx: AuthedContext, query: ListMedicinesQuery) {
    const { rows, total } = await repo.listMedicines(ctx.user.branchId, query);
    const data = rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      genericName: r.genericName,
      category: r.category,
      form: r.form,
      strength: r.strength,
      unit: r.unit,
      priceMinor: r.priceMinor,
      taxPercent: r.taxPercent,
      hsnCode: r.hsnCode,
      reorderLevel: r.reorderLevel,
      maxLevel: r.maxLevel,
      leadTimeDays: r.leadTimeDays,
      quantityOnHand: r.quantityOnHand,
      isActive: r.isActive,
      schedule: r.schedule,
      ...masterSummary(r),
      batchesCount: r._count.batches,
    }));
    return toPage(data, total, query);
  },

  async getMedicine(ctx: AuthedContext, id: string, db: Db = prisma) {
    const medicine = await repo.findMedicineById(ctx.user.branchId, id, db);
    if (!medicine) throw notFound('Medicine');
    const { date: today } = await hospitalToday(ctx);

    return {
      id: medicine.id,
      code: medicine.code,
      name: medicine.name,
      genericName: medicine.genericName,
      category: medicine.category,
      form: medicine.form,
      strength: medicine.strength,
      unit: medicine.unit,
      priceMinor: medicine.priceMinor,
      taxPercent: medicine.taxPercent,
      hsnCode: medicine.hsnCode,
      reorderLevel: medicine.reorderLevel,
      maxLevel: medicine.maxLevel,
      leadTimeDays: medicine.leadTimeDays,
      quantityOnHand: medicine.quantityOnHand,
      isActive: medicine.isActive,
      schedule: medicine.schedule,
      ...masterDetail(medicine),
      batchesCount: medicine.batches.length,
      version: medicine.version,
      batches: medicine.batches.map((b) => ({
        id: b.id,
        batchNumber: b.batchNumber,
        expiryDate: b.expiryDate.toISOString().slice(0, 10),
        quantity: b.quantity,
        unitCostMinor: b.unitCostMinor,
        mrpMinor: b.mrpMinor,
        receivedAt: b.receivedAt.toISOString(),
        ...expiryState(b.expiryDate, today),
      })),
    };
  },

  async createMedicine(ctx: AuthedContext, input: CreateMedicineBody) {
    const existing = await repo.findMedicineByCode(ctx.user.branchId, input.code);
    if (existing) {
      throw conflict(`A medicine with code '${input.code}' already exists in this pharmacy.`);
    }
    await assertBarcodeFree(ctx, input.barcode);

    return prisma.$transaction(async (tx) => {
      const medicine = await repo.createMedicine(
        {
          ...scope(ctx),
          ...stamp(ctx),
          ...input,
          quantityOnHand: 0,
        },
        tx,
      );

      await auditService.record(
        ctx,
        {
          action: 'create',
          entity: 'pharmacy_medicine',
          entityId: medicine.id,
          summary: `Added medicine ${medicine.name} (${medicine.code})${medicine.schedule ? `, Schedule ${medicine.schedule}` : ''}`,
        },
        tx,
      );

      return {
        id: medicine.id,
        code: medicine.code,
        name: medicine.name,
        genericName: medicine.genericName,
        category: medicine.category,
        form: medicine.form,
        strength: medicine.strength,
        unit: medicine.unit,
        priceMinor: medicine.priceMinor,
        taxPercent: medicine.taxPercent,
        hsnCode: medicine.hsnCode,
        reorderLevel: medicine.reorderLevel,
        maxLevel: medicine.maxLevel,
        leadTimeDays: medicine.leadTimeDays,
        quantityOnHand: medicine.quantityOnHand,
        isActive: medicine.isActive,
        schedule: medicine.schedule,
        ...masterDetail(medicine),
        batchesCount: 0,
        version: medicine.version,
        batches: [],
      };
    });
  },

  async updateMedicine(ctx: AuthedContext, id: string, input: UpdateMedicineBody) {
    const existing = await repo.findMedicineById(ctx.user.branchId, id);
    if (!existing) throw notFound('Medicine');
    assertVersion('pharmacy_medicine', existing, input.version);
    if (input.barcode) await assertBarcodeFree(ctx, input.barcode, id);

    return prisma.$transaction(async (tx) => {
      // changeReason goes to the price history, not onto the medicine.
      const { version, changeReason, ...data } = input;
      const updated = await repo.updateMedicine(id, { ...data, updatedBy: ctx.user.id }, version, tx);
      await pricing.createPriceChanges(priceChangeRows(ctx, existing, updated, changeReason), tx);

      await auditService.record(
        ctx,
        {
          action: 'update',
          entity: 'pharmacy_medicine',
          entityId: updated.id,
          summary: `Updated medicine ${updated.name} (${updated.code})`,
          changes: diffChanges(existing, updated, ['name', 'genericName', 'strength', 'priceMinor', 'taxPercent', 'hsnCode', 'reorderLevel', 'maxLevel', 'leadTimeDays', 'isActive', 'schedule', 'manufacturer', 'brandName', 'composition', 'unitsPerPack', 'packLabel', 'barcode', 'rackLocation', 'storageCondition', 'drugClass', 'inFormulary', 'vedClass']),
        },
        tx,
      );

      return this.getMedicine(ctx, id, tx);
    });
  },

  // ---- Batches --------------------------------------------------------------

  async listBatches(ctx: AuthedContext, query: ListBatchesQuery) {
    const { date: today } = await hospitalToday(ctx);
    const { rows, total } = await repo.listBatches(ctx.user.branchId, query, today);

    const data = rows.map((b) => ({
      id: b.id,
      medicineId: b.medicineId,
      medicineName: b.medicine.name,
      medicineCode: b.medicine.code,
      batchNumber: b.batchNumber,
      expiryDate: b.expiryDate.toISOString().slice(0, 10),
      quantity: b.quantity,
      unitCostMinor: b.unitCostMinor,
      mrpMinor: b.mrpMinor,
      receivedAt: b.receivedAt.toISOString(),
      status: b.status,
      markdownPercent: b.markdownPercent,
      ...expiryState(b.expiryDate, today),
    }));

    return toPage(data, total, query);
  },

};
