import { randomUUID } from 'node:crypto';
import { auditService, diffChanges } from '../../audit/index.ts';
import { businessRule, conflict, notFound } from '../../common/errors.ts';
import { detectFileType, fileStorage, safeFileName } from '../../common/file-storage.ts';
import { assertVersion } from '../../common/optimistic-lock.ts';
import { toPage } from '../../common/pagination.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { prisma, type Db } from '../../database/client.ts';
import { opdService } from '../opd/index.ts';
import { patientsService } from '../patients/index.ts';
import { pharmacyRepository } from './pharmacy.repository.ts';
import { safetyRepository as repo } from './pharmacy.safety.repository.ts';
import {
  dailyUnits,
  evaluateSafety,
  generic,
  pairOf,
  type BasketMedicine,
  type InteractionRule,
  type MedicineLimits,
  type RecentMedicine,
  type SafetyWarning,
} from './pharmacy.safety.rules.ts';
import type {
  ClosePendingBody,
  CreateExternalBody,
  CreateInteractionBody,
  LineCounselling,
  ListExternalQuery,
  ListInteractionsQuery,
  ListPendingQuery,
  MedicineSafetyBody,
  SafetyCheckBody,
  UpdateInteractionBody,
} from './pharmacy.safety.schemas.ts';
import { hospitalToday, scope, stamp } from './pharmacy.shared.ts';

// How far back "recent" reaches for interactions and duplicate therapy.
const RECENT_DAYS = 14;
const RETAIN_YEARS = 2;

export interface UploadedFile {
  buffer: Buffer;
  originalname: string;
  size: number;
}

const toInteraction = (r: { id: string; genericA: string; genericB: string; severity: 'MINOR' | 'MODERATE' | 'MAJOR' | 'CONTRAINDICATED'; message: string; isActive: boolean; version: number }) => ({
  id: r.id,
  genericA: r.genericA,
  genericB: r.genericB,
  severity: r.severity,
  message: r.message,
  isActive: r.isActive,
  version: r.version,
});

type ExternalRow = NonNullable<Awaited<ReturnType<typeof repo.findExternal>>>;

function toExternalSummary(r: Omit<ExternalRow, 'sales'>, sales: number) {
  return {
    id: r.id,
    patientId: r.patientId,
    patientName: r.patientName,
    doctorName: r.doctorName,
    doctorRegistrationNumber: r.doctorRegistrationNumber,
    clinic: r.clinic,
    prescribedOn: r.prescribedOn.toISOString().slice(0, 10),
    refillsAllowed: r.refillsAllowed,
    refillsUsed: Math.max(0, sales - 1),
    retainUntil: r.retainUntil.toISOString().slice(0, 10),
    hasDocument: r.documentKey !== null,
    createdAt: r.createdAt.toISOString(),
  };
}

function ageYears(dateOfBirth: string | null | undefined) {
  if (!dateOfBirth) return null;
  const birth = new Date(`${dateOfBirth}T00:00:00Z`);
  if (Number.isNaN(birth.getTime())) return null;
  const now = new Date();
  let years = now.getUTCFullYear() - birth.getUTCFullYear();
  if (now.getUTCMonth() < birth.getUTCMonth() || (now.getUTCMonth() === birth.getUTCMonth() && now.getUTCDate() < birth.getUTCDate())) years -= 1;
  return Math.max(0, years);
}

async function externalOrThrow(ctx: AuthedContext, id: string, db: Db = prisma) {
  const row = await repo.findExternal(ctx.user.branchId, id, db);
  if (!row) throw notFound('Outside prescription');
  return row;
}

// One sale line as the safety hooks see it.
interface SafetyItem {
  medicineId: string;
  quantity: number;
  prescriptionItemId?: string | null;
  prescribedQuantity?: number | null;
  counselling?: LineCounselling;
}

export const safetyService = {
  // ---- Interaction table ---------------------------------------------------------

  async listInteractions(ctx: AuthedContext, query: ListInteractionsQuery) {
    const { rows, total } = await repo.listInteractions(ctx.user.branchId, query);
    return toPage(rows.map(toInteraction), total, query);
  },

  async createInteraction(ctx: AuthedContext, input: CreateInteractionBody) {
    const [genericA, genericB] = pairOf(input.genericA, input.genericB);
    if (await repo.findInteractionByPair(ctx.user.branchId, genericA, genericB)) {
      throw conflict(`${genericA} and ${genericB} are already in the interaction list. Edit that row instead.`);
    }
    return prisma.$transaction(async (tx) => {
      const row = await repo.createInteraction({ ...scope(ctx), ...stamp(ctx), genericA, genericB, severity: input.severity, message: input.message }, tx);
      await auditService.record(ctx, { action: 'create', entity: 'pharmacy_interaction', entityId: row.id, summary: `Added interaction ${genericA} + ${genericB} (${input.severity})` }, tx);
      return toInteraction(row);
    });
  },

  async updateInteraction(ctx: AuthedContext, id: string, input: UpdateInteractionBody) {
    const before = await repo.findInteraction(ctx.user.branchId, id);
    if (!before) throw notFound('Interaction');
    const { version, ...changes } = input;
    assertVersion('interaction', before, version);
    return prisma.$transaction(async (tx) => {
      const after = await repo.updateInteraction(id, { ...changes, updatedBy: ctx.user.id }, version, tx);
      await auditService.record(
        ctx,
        { action: 'update', entity: 'pharmacy_interaction', entityId: id, summary: `Changed interaction ${after.genericA} + ${after.genericB}`, changes: diffChanges(before, after, ['severity', 'message', 'isActive'] as const) },
        tx,
      );
      return toInteraction(after);
    });
  },

  // ---- Dose and age limits ---------------------------------------------------------

  async getMedicineSafety(ctx: AuthedContext, medicineId: string) {
    const medicine = await pharmacyRepository.findMedicineById(ctx.user.branchId, medicineId);
    if (!medicine) throw notFound('Medicine');
    const row = await repo.findSafety(medicineId);
    return {
      medicineId,
      medicineName: medicine.name,
      maxDailyDose: row?.maxDailyDose ?? null,
      pregnancyCategory: (row?.pregnancyCategory ?? null) as 'A' | 'B' | 'C' | 'D' | 'X' | null,
      minAgeYears: row?.minAgeYears ?? null,
      version: row?.version ?? null,
    };
  },

  async saveMedicineSafety(ctx: AuthedContext, medicineId: string, input: MedicineSafetyBody) {
    const medicine = await pharmacyRepository.findMedicineById(ctx.user.branchId, medicineId);
    if (!medicine) throw notFound('Medicine');
    const existing = await repo.findSafety(medicineId);
    if (existing) {
      if (input.version === null) throw businessRule('STALE_RECORD', 'Reload the page and try again.');
      assertVersion('limits', existing, input.version);
    }
    await prisma.$transaction(async (tx) => {
      const data = { maxDailyDose: input.maxDailyDose, pregnancyCategory: input.pregnancyCategory, minAgeYears: input.minAgeYears, updatedBy: ctx.user.id };
      const after = existing ? await repo.updateSafety(medicineId, data, existing.version, tx) : await repo.createSafety({ ...scope(ctx), createdBy: ctx.user.id, medicineId, ...data }, tx);
      await auditService.record(
        ctx,
        {
          action: existing ? 'update' : 'create',
          entity: 'pharmacy_medicine_safety',
          entityId: medicineId,
          summary: `Set dose and age limits for ${medicine.name}`,
          changes: existing ? diffChanges(existing, after, ['maxDailyDose', 'pregnancyCategory', 'minAgeYears'] as const) : null,
        },
        tx,
      );
    });
    return this.getMedicineSafety(ctx, medicineId);
  },

  // ---- The check ---------------------------------------------------------------------

  // Warnings for a basket of medicines for one patient. Reads only; the sale and dispense paths call it
  // again inside their transaction and refuse a blocking warning that has no override reason.
  async check(ctx: AuthedContext, input: { patientId: string | null; visitId?: string | null; items: SafetyItem[] }): Promise<SafetyWarning[]> {
    const branchId = ctx.user.branchId;
    const ids = [...new Set(input.items.map((i) => i.medicineId))];
    const medicines = await repo.medicinesByIds(branchId, ids);
    const byId = new Map(medicines.map((m) => [m.id, m]));

    const visit = input.visitId ? await opdService.findCompletedVisit(ctx, input.visitId) : null;
    const lineOf = new Map((visit?.medicines ?? []).map((l) => [l.id, l]));

    const perMedicine = new Map<string, BasketMedicine>();
    for (const item of input.items) {
      const medicine = byId.get(item.medicineId);
      if (!medicine) continue;
      const line = item.prescriptionItemId ? lineOf.get(item.prescriptionItemId) : undefined;
      const units = line ? dailyUnits(line.dose, line.frequency) : null;
      const known = perMedicine.get(medicine.id);
      perMedicine.set(medicine.id, { medicineId: medicine.id, name: medicine.name, genericName: medicine.genericName, dailyUnits: known?.dailyUnits ?? units });
    }
    const basket = [...perMedicine.values()];

    let recent: RecentMedicine[] = [];
    let patient = null as { ageYears: number | null; gender: string | null } | null;
    if (input.patientId) {
      const { date: today } = await hospitalToday(ctx);
      const since = new Date(today.getTime() - RECENT_DAYS * 86_400_000);
      const [brief, prescribed, sold] = await Promise.all([
        patientsService.brief(ctx, input.patientId),
        opdService.recentPrescribedMedicines(ctx, input.patientId, since),
        repo.recentSoldMedicineIds(branchId, input.patientId, since),
      ]);
      patient = { ageYears: ageYears(brief.dateOfBirth), gender: brief.gender };
      // A prescription line is matched to the medicine list by id, else by the code or name the doctor wrote.
      const fromRx: RecentMedicine[] = [];
      for (const p of prescribed) {
        const found = p.medicineId ? (await repo.medicinesByIds(branchId, [p.medicineId]))[0] : await pharmacyRepository.findMedicineByCodeOrName(branchId, p.medicine);
        if (found) fromRx.push({ medicineId: found.id, name: found.name, genericName: found.genericName, source: 'RECENT_PRESCRIPTION' });
      }
      const soldMedicines = await repo.medicinesByIds(branchId, sold);
      recent = [...fromRx, ...soldMedicines.map((m) => ({ medicineId: m.id, name: m.name, genericName: m.genericName, source: 'RECENT_SALE' as const }))];
    }

    const generics = [...new Set([...basket, ...recent].map((m) => generic(m.genericName)).filter(Boolean))];
    const rows = generics.length > 0 ? await repo.activeInteractions(branchId, generics) : [];
    const interactions: InteractionRule[] = rows.map((r) => ({ genericA: r.genericA, genericB: r.genericB, severity: r.severity, message: r.message }));
    const limits = new Map<string, MedicineLimits>((await repo.safetyOf(ids)).map((s) => [s.medicineId, { maxDailyDose: s.maxDailyDose, pregnancyCategory: s.pregnancyCategory, minAgeYears: s.minAgeYears }]));

    return evaluateSafety({ basket, recent, interactions, limits, patient });
  },

  // For a sale or dispense, before stock moves: a blocking warning stops it until a reason is given.
  async assertSafe(ctx: AuthedContext, input: { patientId: string | null; visitId?: string | null; items: SafetyItem[]; overrideReason: string | null }) {
    const warnings = await this.check(ctx, input);
    const blocking = warnings.filter((w) => w.blocking);
    if (blocking.length > 0 && !input.overrideReason) {
      throw businessRule('SAFETY_WARNING', `${blocking.map((w) => w.message).join(' ')} Check with the doctor, then give the reason to go ahead.`, { safetyWarnings: warnings });
    }
    return { warnings, overridden: blocking.length > 0 };
  },

  // After the sale is saved, in the same transaction: counselling, the override audit, the outside
  // prescription link, and any balance left on a part-filled prescription line.
  async afterSale(
    ctx: AuthedContext,
    input: {
      saleId: string;
      saleNumber: string;
      patientId: string | null;
      visitId?: string | null;
      items: SafetyItem[];
      safety: { warnings: SafetyWarning[]; overridden: boolean };
      overrideReason: string | null;
      externalPrescriptionId?: string | null;
    },
    tx: Db,
  ) {
    const counselled = new Map<string, NonNullable<LineCounselling>>();
    for (const item of input.items) {
      const c = item.counselling;
      if (c && (c.howToTake || c.foodAdvice || c.warnings) && !counselled.has(item.medicineId)) counselled.set(item.medicineId, c);
    }
    if (counselled.size > 0) {
      await repo.createCounselling(
        [...counselled].map(([medicineId, c]) => ({ ...scope(ctx), saleId: input.saleId, medicineId, howToTake: c.howToTake, foodAdvice: c.foodAdvice, warnings: c.warnings, createdBy: ctx.user.id })),
        tx,
      );
    }

    if (input.safety.overridden) {
      const list = input.safety.warnings.filter((w) => w.blocking).map((w) => w.message).join(' ');
      await auditService.record(
        ctx,
        { action: 'create', entity: 'pharmacy_safety_override', entityId: input.saleId, patientId: input.patientId ?? undefined, summary: `Sale ${input.saleNumber} went ahead despite a safety warning (${input.overrideReason}): ${list}`.slice(0, 1000) },
        tx,
      );
    }

    if (input.externalPrescriptionId) {
      await repo.linkExternalSale({ ...scope(ctx), externalPrescriptionId: input.externalPrescriptionId, saleId: input.saleId, createdBy: ctx.user.id }, tx);
    }

    if (input.visitId) {
      await repo.markArrivalDispensed(input.visitId, tx);
      await this.recordBalances(ctx, input.visitId, input.patientId, input.items, tx);
    }
  },

  // The outside prescription a sale fills must exist and have fills left (the first fill, then refills).
  async assertExternalUsable(ctx: AuthedContext, id: string) {
    const rx = await externalOrThrow(ctx, id);
    if (rx.sales.length >= 1 + rx.refillsAllowed) {
      throw businessRule('REFILLS_EXHAUSTED', `This prescription allows ${1 + rx.refillsAllowed} fill${rx.refillsAllowed === 0 ? '' : 's'} and all have been given.`);
    }
  },

  // ---- Counselling --------------------------------------------------------------------

  async counsellingOfSale(ctx: AuthedContext, saleId: string) {
    const sale = await pharmacyRepository.findSaleById(ctx.user.branchId, saleId);
    if (!sale) throw notFound('Pharmacy sale');
    const rows = await repo.countsellingOfSale(saleId);
    const names = new Map((await repo.medicinesByIds(ctx.user.branchId, rows.map((r) => r.medicineId))).map((m) => [m.id, m.name]));
    return rows.map((r) => ({
      medicineId: r.medicineId,
      medicineName: names.get(r.medicineId) ?? 'Medicine',
      howToTake: r.howToTake,
      foodAdvice: r.foodAdvice as 'BEFORE_FOOD' | 'AFTER_FOOD' | 'WITH_FOOD' | 'EMPTY_STOMACH' | 'ANY_TIME' | null,
      warnings: r.warnings,
    }));
  },

  // ---- Outside prescriptions ------------------------------------------------------------

  async listExternal(ctx: AuthedContext, query: ListExternalQuery) {
    const { rows, total } = await repo.listExternal(ctx.user.branchId, query);
    return toPage(rows.map((r) => toExternalSummary(r, r._count.sales)), total, query);
  },

  async getExternal(ctx: AuthedContext, id: string) {
    const row = await externalOrThrow(ctx, id);
    if (row.patientId) {
      await auditService.record(ctx, { action: 'read', entity: 'pharmacy_external_prescription', entityId: id, patientId: row.patientId, summary: 'Viewed an outside prescription' });
    }
    return this.detailOf(ctx, row);
  },

  async detailOf(ctx: AuthedContext, row: ExternalRow) {
    const saleNumbers = new Map<string, string>();
    for (const s of row.sales) {
      const sale = await pharmacyRepository.findSaleById(ctx.user.branchId, s.saleId);
      if (sale) saleNumbers.set(s.saleId, sale.saleNumber);
    }
    return {
      ...toExternalSummary(row, row.sales.length),
      notes: row.notes,
      documentName: row.documentName,
      sales: row.sales.map((s) => ({ saleId: s.saleId, saleNumber: saleNumbers.get(s.saleId) ?? '', createdAt: s.createdAt.toISOString() })),
    };
  },

  async createExternal(ctx: AuthedContext, input: CreateExternalBody) {
    if (input.patientId) await patientsService.brief(ctx, input.patientId);
    const { date: today } = await hospitalToday(ctx);
    // Kept two years from the later of the prescription date and today: it may be an old prescription.
    const from = new Date(Math.max(new Date(`${input.prescribedOn}T00:00:00Z`).getTime(), today.getTime()));
    const retainUntil = new Date(from);
    retainUntil.setUTCFullYear(retainUntil.getUTCFullYear() + RETAIN_YEARS);
    return prisma.$transaction(async (tx) => {
      const row = await repo.createExternal(
        {
          ...scope(ctx),
          ...stamp(ctx),
          patientId: input.patientId,
          patientName: input.patientName,
          doctorName: input.doctorName,
          doctorRegistrationNumber: input.doctorRegistrationNumber,
          clinic: input.clinic,
          prescribedOn: new Date(`${input.prescribedOn}T00:00:00Z`),
          notes: input.notes,
          refillsAllowed: input.refillsAllowed,
          retainUntil,
        },
        tx,
      );
      await auditService.record(
        ctx,
        { action: 'create', entity: 'pharmacy_external_prescription', entityId: row.id, patientId: input.patientId ?? undefined, summary: `Recorded outside prescription by ${input.doctorName} (${input.doctorRegistrationNumber})` },
        tx,
      );
      return this.detailOf(ctx, { ...row, sales: [] });
    });
  },

  async uploadExternalDocument(ctx: AuthedContext, id: string, file: UploadedFile | undefined) {
    if (!file || file.size === 0) throw businessRule('FILE_REQUIRED', 'Choose a file to upload.');
    const type = detectFileType(file.buffer);
    if (!type) throw businessRule('UNSUPPORTED_FILE_TYPE', 'Upload a PDF, JPEG or PNG file.');
    const row = await externalOrThrow(ctx, id);
    if (row.documentKey) throw conflict('This prescription already has its image. A kept prescription cannot be replaced.');
    const key = `pharmacy/external-prescriptions/${row.id}/${randomUUID()}.${type.extension}`;
    await fileStorage.put(key, file.buffer, type.mimeType);
    const name = safeFileName(file.originalname, type.extension, 'prescription');
    await prisma.$transaction(async (tx) => {
      const attached = await repo.attachExternalDocument(id, { documentKey: key, documentName: name, documentMimeType: type.mimeType, documentSize: file.size, updatedBy: ctx.user.id }, tx);
      if (!attached) throw conflict('This prescription already has its image. A kept prescription cannot be replaced.');
      await auditService.record(ctx, { action: 'update', entity: 'pharmacy_external_prescription', entityId: id, patientId: row.patientId ?? undefined, summary: 'Attached the image of an outside prescription' }, tx);
    });
    return this.detailOf(ctx, await externalOrThrow(ctx, id));
  },

  async openExternalDocument(ctx: AuthedContext, id: string) {
    const row = await externalOrThrow(ctx, id);
    if (!row.documentKey) throw notFound('Prescription image');
    const stream = await fileStorage.read(row.documentKey);
    if (!stream) throw notFound('Prescription image');
    if (row.patientId) {
      await auditService.record(ctx, { action: 'read', entity: 'pharmacy_external_prescription', entityId: id, patientId: row.patientId, summary: 'Opened the image of an outside prescription' });
    }
    return { stream, mimeType: row.documentMimeType ?? 'application/octet-stream', fileName: row.documentName ?? 'prescription', sizeBytes: row.documentSize ?? 0 };
  },

  // ---- Partial dispense: pending balances ------------------------------------------------

  // A prescription line given in part keeps its balance open; a later fill that completes it closes it.
  async recordBalances(ctx: AuthedContext, visitId: string, patientId: string | null, items: SafetyItem[], tx: Db) {
    if (!patientId) return;
    const given = new Map<string, { quantity: number; prescribed: number | null; medicineId: string }>();
    for (const item of items) {
      if (!item.prescriptionItemId) continue;
      const known = given.get(item.prescriptionItemId);
      given.set(item.prescriptionItemId, { quantity: (known?.quantity ?? 0) + item.quantity, prescribed: item.prescribedQuantity ?? known?.prescribed ?? null, medicineId: item.medicineId });
    }
    if (given.size === 0) return;
    const visit = await opdService.findCompletedVisit(ctx, visitId);
    const lines = new Map((visit?.medicines ?? []).map((l) => [l.id, l]));
    for (const [prescriptionItemId, g] of given) {
      const existing = await repo.findPendingByPrescriptionItem(prescriptionItemId, tx);
      const prescribed = g.prescribed ?? existing?.prescribedQuantity ?? null;
      if (prescribed === null) continue;
      const total = (existing?.dispensedQuantity ?? 0) + g.quantity;
      const done = total >= prescribed;
      if (existing) {
        await repo.updatePending(existing.id, done ? { dispensedQuantity: total, status: 'CLOSED', closedReason: 'Given in full', closedAt: new Date(), closedBy: ctx.user.id, updatedBy: ctx.user.id } : { dispensedQuantity: total, updatedBy: ctx.user.id }, undefined, tx);
      } else if (!done) {
        await repo.createPending(
          { ...scope(ctx), ...stamp(ctx), visitId, prescriptionItemId, patientId, medicineId: g.medicineId, medicineName: lines.get(prescriptionItemId)?.medicine ?? 'Medicine', prescribedQuantity: prescribed, dispensedQuantity: total },
          tx,
        );
      }
    }
  },

  async listPending(ctx: AuthedContext, query: ListPendingQuery) {
    const { rows, total } = await repo.listPending(ctx.user.branchId, query, null);
    const patients = await patientsService.briefs(ctx, rows.map((r) => r.patientId));
    return toPage(
      rows.map((r) => ({
        id: r.id,
        visitId: r.visitId,
        patientId: r.patientId,
        patientName: patients.get(r.patientId)?.fullName ?? 'Unknown patient',
        medicineName: r.medicineName,
        prescribedQuantity: r.prescribedQuantity,
        dispensedQuantity: r.dispensedQuantity,
        balanceQuantity: Math.max(0, r.prescribedQuantity - r.dispensedQuantity),
        status: r.status,
        createdAt: r.createdAt.toISOString(),
        version: r.version,
      })),
      total,
      query,
    );
  },

  async closePending(ctx: AuthedContext, id: string, input: ClosePendingBody) {
    const before = await repo.findPending(ctx.user.branchId, id);
    if (!before) throw notFound('Pending balance');
    if (before.status === 'CLOSED') throw conflict('This balance is already closed.');
    assertVersion('balance', before, input.version);
    return prisma.$transaction(async (tx) => {
      const after = await repo.updatePending(id, { status: 'CLOSED', closedReason: input.reason, closedAt: new Date(), closedBy: ctx.user.id, updatedBy: ctx.user.id }, input.version, tx);
      await auditService.record(ctx, { action: 'update', entity: 'pharmacy_pending_item', entityId: id, patientId: after.patientId, summary: `Closed the balance of ${after.medicineName}: ${input.reason}` }, tx);
      const patient = await patientsService.brief(ctx, after.patientId, tx);
      return {
        id: after.id,
        visitId: after.visitId,
        patientId: after.patientId,
        patientName: patient.fullName,
        medicineName: after.medicineName,
        prescribedQuantity: after.prescribedQuantity,
        dispensedQuantity: after.dispensedQuantity,
        balanceQuantity: Math.max(0, after.prescribedQuantity - after.dispensedQuantity),
        status: after.status,
        createdAt: after.createdAt.toISOString(),
        version: after.version,
      };
    });
  },

  // Visits (of the given ones) that still have an open balance.
  async openBalanceVisitIds(ctx: AuthedContext, visitIds: string[]) {
    if (visitIds.length === 0) return new Set<string>();
    const rows = await Promise.all(visitIds.map((v) => repo.pendingForVisit(ctx.user.branchId, v)));
    return new Set(rows.flat().filter((r) => r.status === 'OPEN').map((r) => r.visitId));
  },

  // ---- Worklist badge and the OPD hand-over -------------------------------------------------

  async worklistSummary(ctx: AuthedContext) {
    const [waitingPrescriptions, openBalances] = await Promise.all([repo.countWaitingArrivals(ctx.user.branchId), repo.countOpenPending(ctx.user.branchId)]);
    return { waitingPrescriptions, openBalances };
  },

  // A completed OPD visit with medicines reached the pharmacy (called by the OpdVisitCompleted handler).
  async onPrescriptionReady(ctx: AuthedContext, e: { visitId: string; patientId: string; doctorId: string; medicineCount: number; branchId: string; hospitalId: string }, tx: Db) {
    await repo.createArrival({ hospitalId: e.hospitalId, branchId: e.branchId, visitId: e.visitId, patientId: e.patientId, doctorId: e.doctorId, medicineCount: e.medicineCount }, tx);
  },
};
