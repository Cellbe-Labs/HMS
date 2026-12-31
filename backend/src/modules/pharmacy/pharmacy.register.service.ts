import { auditService } from '../../audit/index.ts';
import { notFound } from '../../common/errors.ts';
import { toPage } from '../../common/pagination.ts';
import { dayRangeIn } from '../../common/time-zone.ts';
import { usersService } from '../auth/index.ts';
import { patientsService } from '../patients/index.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { pharmacyRepository as repo } from './pharmacy.repository.ts';
import { hospitalToday, addDays, dayOf } from './pharmacy.shared.ts';

import type { ExpiryReportQuery, ListRegisterQuery, WitnessesQuery } from './pharmacy.schemas.ts';

export const registerService = {
  // ---- Controlled-drug register (wave 4) ----------------------------------------
  // Every stock change of a scheduled medicine, oldest first, with the batch's balance after it.
  // Dates are the hospital's days. Rows that name a patient are audited as reads of their record.

  async listRegister(ctx: AuthedContext, query: ListRegisterQuery) {
    const { timezone } = await hospitalToday(ctx);
    const range = {
      start: query.from ? dayRangeIn(timezone, query.from).start : undefined,
      end: query.to ? dayRangeIn(timezone, query.to).end : undefined,
    };
    const { rows, total } = await repo.listRegister(ctx.user.branchId, query, range);
    const patientIds = [...new Set(rows.map((r) => r.patientId).filter((x): x is string => Boolean(x)))];
    const [patients, names] = await Promise.all([
      patientsService.briefs(ctx, patientIds),
      usersService.names(ctx, rows.flatMap((r) => [r.createdBy, r.witnessId])),
    ]);
    for (const patientId of patientIds) {
      await auditService.record(ctx, { action: 'read', entity: 'pharmacy_controlled_register', entityId: patientId, patientId, summary: 'Viewed the controlled-drug register' });
    }
    const data = rows.map((r) => {
      const p = r.patientId ? patients.get(r.patientId) : null;
      return {
        id: r.id,
        createdAt: r.createdAt.toISOString(),
        medicineId: r.medicineId,
        medicineCode: r.medicine.code,
        medicineName: r.medicine.name,
        strength: r.medicine.strength,
        schedule: r.schedule,
        batchId: r.batchId,
        batchNumber: r.batch.batchNumber,
        expiryDate: dayOf(r.batch.expiryDate),
        entryType: r.entryType,
        quantity: r.quantity,
        batchBalanceAfter: r.batchBalanceAfter,
        referenceId: r.referenceId,
        referenceNumber: r.referenceNumber,
        patientId: r.patientId,
        patientName: p?.fullName ?? null,
        uhid: p?.mrn ?? null,
        prescriberName: r.prescriberName,
        prescriberRegistrationNumber: r.prescriberRegistrationNumber,
        witnessName: r.witnessId ? (names.get(r.witnessId) ?? null) : null,
        recordedByName: r.createdBy ? (names.get(r.createdBy) ?? null) : null,
        note: r.note,
      };
    });
    return toPage(data, total, query);
  },


  // ---- Expiry report (wave 4) ---------------------------------------------------
  // Batches in stock expiring within N days of the hospital's today (expired ones too), valued at cost.

  async expiryReport(ctx: AuthedContext, query: ExpiryReportQuery) {
    const { day, date: today } = await hospitalToday(ctx);
    const until = addDays(today, query.days);
    const [{ rows, total }, value] = await Promise.all([repo.expiringBatches(ctx.user.branchId, query, until), repo.expiringValue(ctx.user.branchId, dayOf(until), day)]);
    const data = rows.map((b) => ({
      id: b.id,
      medicineId: b.medicineId,
      medicineCode: b.medicine.code,
      medicineName: b.medicine.name,
      schedule: b.medicine.schedule,
      batchNumber: b.batchNumber,
      expiryDate: dayOf(b.expiryDate),
      daysToExpiry: Math.round((b.expiryDate.getTime() - today.getTime()) / 86_400_000),
      quantity: b.quantity,
      unitCostMinor: b.unitCostMinor,
      costValueMinor: b.quantity * b.unitCostMinor,
      isExpired: b.expiryDate < today,
    }));
    return { ...toPage(data, total, query), summary: { days: query.days, until: dayOf(until), costValueMinor: Number(value.cost), expiredCostValueMinor: Number(value.expired) } };
  },

  // ---- Generic substitutes (wave 4) ---------------------------------------------
  // Other active medicines in date stock with the same generic name and strength.

  async substitutes(ctx: AuthedContext, medicineId: string) {
    const medicine = await repo.findMedicineById(ctx.user.branchId, medicineId);
    if (!medicine) throw notFound('Medicine');
    if (!medicine.genericName) return [];
    const { date: today } = await hospitalToday(ctx);
    const rows = await repo.findSubstitutes(ctx.user.branchId, { id: medicine.id, genericName: medicine.genericName, strength: medicine.strength }, today);
    return rows
      .map((m) => ({
        id: m.id,
        code: m.code,
        name: m.name,
        genericName: m.genericName,
        strength: m.strength,
        form: m.form,
        unit: m.unit,
        priceMinor: m.priceMinor,
        taxPercent: m.taxPercent,
        schedule: m.schedule,
        availableStock: m.batches.reduce((sum, b) => sum + b.quantity, 0),
        firstBatchId: m.batches[0]?.id ?? null,
      }))
      .filter((m) => m.availableStock > 0);
  },

  // Who can witness wastage: active logins of the hospital other than the caller.
  async witnesses(ctx: AuthedContext, query: WitnessesQuery) {
    const page = await usersService.list(ctx, { page: 1, pageSize: 50, search: query.search, isActive: true, status: undefined, roleId: undefined, sort: undefined });
    return page.data.filter((u) => u.id !== ctx.user.id).map((u) => ({ id: u.id, fullName: u.fullName }));
  },
};
