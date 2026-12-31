import type { Prisma } from '../../database/generated/client.ts';
import { prisma, type Db } from '../../database/client.ts';
import { bumpVersion, versionWhere } from '../../common/optimistic-lock.ts';
import { skipTake } from '../../common/pagination.ts';

// Stock control: batch holds and recalls, stores, counts, transfers and near expiry.
// A batch with no store is in the branch's main store.
export const stockControlRepository = {
  // ---- Batches ----
  async batchWithMedicine(branchId: string, id: string, db: Db = prisma) {
    return db.pharmacyBatch.findFirst({ where: { branchId, id }, include: { medicine: true } });
  },

  async setBatchStatus(branchId: string, id: string, status: 'ACTIVE' | 'QUARANTINED' | 'RECALLED', statusReason: string | null, userId: string, db: Db = prisma) {
    return db.pharmacyBatch.updateMany({ where: { branchId, id }, data: { status, statusReason, updatedBy: userId } });
  },

  async setMarkdown(branchId: string, id: string, markdownPercent: number, userId: string, db: Db = prisma) {
    return db.pharmacyBatch.updateMany({ where: { branchId, id }, data: { markdownPercent, updatedBy: userId } });
  },

  // Takes units from one batch only (the medicine's branch total does not change on a transfer).
  async takeFromBatch(batchId: string, quantity: number, db: Db) {
    const r = await db.pharmacyBatch.updateMany({ where: { id: batchId, quantity: { gte: quantity } }, data: { quantity: { decrement: quantity } } });
    return r.count === 1;
  },

  // Puts units into the matching batch of the destination store, making it when it is not there yet.
  async putIntoStore(
    source: { branchId: string; hospitalId: string; medicineId: string; batchNumber: string; expiryDate: Date; unitCostMinor: number; mrpMinor: number; status: 'ACTIVE' | 'QUARANTINED' | 'RECALLED'; markdownPercent: number },
    storeId: string | null,
    quantity: number,
    userId: string,
    db: Db,
  ) {
    const found = await db.pharmacyBatch.findFirst({
      where: { branchId: source.branchId, medicineId: source.medicineId, batchNumber: source.batchNumber, expiryDate: source.expiryDate, storeId },
    });
    if (found) {
      await db.pharmacyBatch.update({ where: { id: found.id }, data: { quantity: { increment: quantity }, updatedBy: userId } });
      return found.id;
    }
    const made = await db.pharmacyBatch.create({
      data: {
        hospitalId: source.hospitalId,
        branchId: source.branchId,
        medicineId: source.medicineId,
        batchNumber: source.batchNumber,
        expiryDate: source.expiryDate,
        quantity,
        unitCostMinor: source.unitCostMinor,
        mrpMinor: source.mrpMinor,
        status: source.status,
        markdownPercent: source.markdownPercent,
        storeId,
        createdBy: userId,
        updatedBy: userId,
      },
    });
    return made.id;
  },

  // ---- Recalls ----
  async createRecall(data: Prisma.PharmacyRecallUncheckedCreateInput, db: Db = prisma) {
    return db.pharmacyRecall.create({ data });
  },
  async findRecall(branchId: string, id: string, db: Db = prisma) {
    return db.pharmacyRecall.findFirst({ where: { branchId, id } });
  },
  async listRecalls(branchId: string, query: { page: number; pageSize: number; search?: string }) {
    const where: Prisma.PharmacyRecallWhereInput = {
      branchId,
      ...(query.search ? { OR: [{ recallNumber: { contains: query.search, mode: 'insensitive' } }, { medicineName: { contains: query.search, mode: 'insensitive' } }, { batchNumber: { contains: query.search, mode: 'insensitive' } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      prisma.pharmacyRecall.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], ...skipTake(query) }),
      prisma.pharmacyRecall.count({ where }),
    ]);
    return { rows, total };
  },
  // Every sale or dispense line of the batch, newest first.
  async saleLinesOfBatch(branchId: string, batchId: string) {
    return prisma.pharmacySaleLine.findMany({
      where: { branchId, batchId, sale: { status: 'COMPLETED' } },
      select: { id: true, quantity: true, sale: { select: { id: true, saleNumber: true, patientId: true, createdAt: true } } },
      orderBy: { createdAt: 'desc' },
      take: 1000,
    });
  },
  async returnedQuantityBySaleLine(branchId: string, batchId: string) {
    const rows = await prisma.pharmacyReturnLine.findMany({ where: { branchId, batchId }, select: { saleLineId: true, quantity: true } });
    const out = new Map<string, number>();
    for (const r of rows) if (r.saleLineId) out.set(r.saleLineId, (out.get(r.saleLineId) ?? 0) + r.quantity);
    return out;
  },

  // ---- Stores ----
  async listStores(branchId: string) {
    return prisma.pharmacyStore.findMany({ where: { branchId, deletedAt: null }, orderBy: [{ kind: 'asc' }, { name: 'asc' }] });
  },
  async findStore(branchId: string, id: string, db: Db = prisma) {
    return db.pharmacyStore.findFirst({ where: { branchId, id, deletedAt: null } });
  },
  async findStoreByCode(branchId: string, code: string, db: Db = prisma) {
    return db.pharmacyStore.findFirst({ where: { branchId, code } });
  },
  async createStore(data: Prisma.PharmacyStoreUncheckedCreateInput, db: Db = prisma) {
    return db.pharmacyStore.create({ data });
  },
  async updateStore(id: string, expected: number, data: Prisma.PharmacyStoreUncheckedUpdateInput, db: Db = prisma) {
    const r = await db.pharmacyStore.updateMany({ where: { id, ...versionWhere(expected) }, data: { ...data, ...bumpVersion } });
    return r.count === 1;
  },
  async stockValueByStore(branchId: string) {
    return prisma.$queryRaw<{ store_id: string | null; batches: bigint; units: bigint; cost: bigint | null }[]>`
      SELECT store_id, COUNT(*)::bigint AS batches, SUM(quantity)::bigint AS units, SUM(quantity::bigint * unit_cost_minor)::bigint AS cost
      FROM pharmacy.pharmacy_batch WHERE branch_id = ${branchId}::uuid AND quantity > 0 GROUP BY store_id`;
  },

  // ---- Counts ----
  async batchesForCount(branchId: string, storeIds: (string | null)[]) {
    return prisma.pharmacyBatch.findMany({
      where: {
        branchId,
        quantity: { gt: 0 },
        // A null store id is the main store, which Prisma cannot match with `in`.
        OR: [
          ...(storeIds.some((id) => id === null) ? [{ storeId: null }] : []),
          ...(storeIds.some((id) => id !== null) ? [{ storeId: { in: storeIds.filter((id): id is string => id !== null) } }] : []),
        ],
      },
      include: { medicine: { select: { name: true, code: true } } },
      orderBy: [{ medicine: { name: 'asc' } }, { expiryDate: 'asc' }],
      take: 2001,
    });
  },
  async createCount(data: Prisma.PharmacyStockCountUncheckedCreateInput, lines: Prisma.PharmacyStockCountLineUncheckedCreateWithoutCountInput[], db: Db) {
    const count = await db.pharmacyStockCount.create({ data });
    if (lines.length > 0) await db.pharmacyStockCountLine.createMany({ data: lines.map((l) => ({ ...l, countId: count.id })) });
    return count;
  },
  async findCount(branchId: string, id: string, db: Db = prisma) {
    return db.pharmacyStockCount.findFirst({
      where: { branchId, id },
      include: { lines: { orderBy: [{ medicineName: 'asc' }, { expiryDate: 'asc' }, { id: 'asc' }] } },
    });
  },
  async listCounts(branchId: string, query: { page: number; pageSize: number; search?: string; status?: 'DRAFT' | 'COUNTING' | 'SUBMITTED' | 'APPROVED' }) {
    const where: Prisma.PharmacyStockCountWhereInput = { branchId, ...(query.status ? { status: query.status } : {}), ...(query.search ? { countNumber: { contains: query.search, mode: 'insensitive' } } : {}) };
    const [rows, total] = await Promise.all([
      prisma.pharmacyStockCount.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], ...skipTake(query), include: { _count: { select: { lines: true } } } }),
      prisma.pharmacyStockCount.count({ where }),
    ]);
    return { rows, total };
  },
  async setCountedQuantity(lineId: string, countId: string, countedQuantity: number | null, db: Db) {
    const r = await db.pharmacyStockCountLine.updateMany({ where: { id: lineId, countId }, data: { countedQuantity } });
    return r.count === 1;
  },
  async claimCount(id: string, expected: number, from: ('DRAFT' | 'COUNTING' | 'SUBMITTED')[], data: Prisma.PharmacyStockCountUncheckedUpdateManyInput, db: Db) {
    const r = await db.pharmacyStockCount.updateMany({ where: { id, status: { in: from }, ...versionWhere(expected) }, data: { ...data, ...bumpVersion } });
    return r.count === 1;
  },

  // ---- Transfers ----
  async createTransfer(data: Prisma.PharmacyTransferUncheckedCreateInput, lines: Prisma.PharmacyTransferLineUncheckedCreateWithoutTransferInput[], db: Db) {
    const t = await db.pharmacyTransfer.create({ data });
    await db.pharmacyTransferLine.createMany({ data: lines.map((l) => ({ ...l, transferId: t.id })) });
    return t;
  },
  async findTransfer(branchId: string, id: string, db: Db = prisma) {
    return db.pharmacyTransfer.findFirst({ where: { branchId, id }, include: { lines: { orderBy: [{ medicineName: 'asc' }, { id: 'asc' }] } } });
  },
  async listTransfers(branchId: string, query: { page: number; pageSize: number; search?: string; status?: 'REQUESTED' | 'IN_TRANSIT' | 'RECEIVED' | 'CANCELLED' }) {
    const where: Prisma.PharmacyTransferWhereInput = { branchId, ...(query.status ? { status: query.status } : {}), ...(query.search ? { transferNumber: { contains: query.search, mode: 'insensitive' } } : {}) };
    const [rows, total] = await Promise.all([
      prisma.pharmacyTransfer.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], ...skipTake(query), include: { _count: { select: { lines: true } } } }),
      prisma.pharmacyTransfer.count({ where }),
    ]);
    return { rows, total };
  },
  async claimTransfer(id: string, expected: number, from: 'REQUESTED' | 'IN_TRANSIT', data: Prisma.PharmacyTransferUncheckedUpdateManyInput, db: Db) {
    const r = await db.pharmacyTransfer.updateMany({ where: { id, status: from, ...versionWhere(expected) }, data: { ...data, ...bumpVersion } });
    return r.count === 1;
  },

  // ---- Near expiry ----
  async listRules(branchId: string, db: Db = prisma) {
    return db.pharmacyNearExpiryRule.findMany({ where: { branchId }, orderBy: { category: 'asc' } });
  },
  async replaceRules(branchId: string, hospitalId: string, userId: string, rules: { category: string; days: number }[], db: Db) {
    await db.pharmacyNearExpiryRule.deleteMany({ where: { branchId } });
    if (rules.length > 0) await db.pharmacyNearExpiryRule.createMany({ data: rules.map((r) => ({ branchId, hospitalId, category: r.category, days: r.days, createdBy: userId, updatedBy: userId })) });
  },
  // Batches in stock inside their category's window (or already expired), soonest first.
  async nearExpiryBatches(
    branchId: string,
    where: { today: Date; view: 'near' | 'expired'; rules: { category: string; days: number }[]; defaultUntil: Date; untilFor: (days: number) => Date; markedDown?: boolean },
    query: { page: number; pageSize: number; search?: string },
  ) {
    const windowOr: Prisma.PharmacyBatchWhereInput[] = [
      ...where.rules.filter((r) => r.category !== '').map((r) => ({ medicine: { category: r.category }, expiryDate: { gte: where.today, lte: where.untilFor(r.days) } })),
      { medicine: { OR: [{ category: null }, { category: { notIn: where.rules.map((r) => r.category) } }] }, expiryDate: { gte: where.today, lte: where.defaultUntil } },
    ];
    const filter: Prisma.PharmacyBatchWhereInput = {
      branchId,
      quantity: { gt: 0 },
      ...(where.view === 'expired' ? { expiryDate: { lt: where.today } } : { OR: windowOr }),
      ...(where.markedDown === undefined ? {} : where.markedDown ? { markdownPercent: { gt: 0 } } : { markdownPercent: 0 }),
      ...(query.search ? { AND: [{ OR: [{ batchNumber: { contains: query.search, mode: 'insensitive' } }, { medicine: { name: { contains: query.search, mode: 'insensitive' } } }] }] } : {}),
    };
    const [rows, total, sums] = await Promise.all([
      prisma.pharmacyBatch.findMany({ where: filter, orderBy: [{ expiryDate: 'asc' }, { id: 'asc' }], ...skipTake(query), include: { medicine: { select: { id: true, code: true, name: true, category: true, schedule: true, priceMinor: true } } } }),
      prisma.pharmacyBatch.count({ where: filter }),
      prisma.pharmacyBatch.findMany({ where: filter, select: { quantity: true, unitCostMinor: true } }),
    ]);
    const costValueMinor = sums.reduce((s, b) => s + b.quantity * b.unitCostMinor, 0);
    return { rows, total, costValueMinor };
  },
  // Inserts the day's notice rows and returns the batch ids that were new today.
  async claimNoticeDay(branchId: string, hospitalId: string, day: string, batchIds: string[], db: Db) {
    if (batchIds.length === 0) return [] as string[];
    const rows = await db.$queryRaw<{ batch_id: string }[]>`
      INSERT INTO pharmacy.pharmacy_near_expiry_notice (id, hospital_id, branch_id, batch_id, day)
      SELECT gen_random_uuid(), ${hospitalId}::uuid, ${branchId}::uuid, b, ${day}::date FROM unnest(${batchIds}::uuid[]) AS b
      ON CONFLICT (batch_id, day) DO NOTHING RETURNING batch_id`;
    return rows.map((r) => r.batch_id);
  },
  async expiredBatches(branchId: string, ids: string[], today: Date, db: Db) {
    return db.pharmacyBatch.findMany({ where: { branchId, id: { in: ids }, expiryDate: { lt: today }, quantity: { gt: 0 } }, include: { medicine: true } });
  },
};
