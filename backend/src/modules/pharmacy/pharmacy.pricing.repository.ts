import type { Prisma } from '../../database/generated/client.ts';
import { prisma, type Db } from '../../database/client.ts';
import { bumpVersion, versionWhere } from '../../common/optimistic-lock.ts';
import { skipTake } from '../../common/pagination.ts';

// Medicine pricing (step 3): price history, price lists and their items, free-goods schemes, and the
// barcode lookups. Only this repository (and pharmacy.repository.ts) touch these tables.
export const pricingRepository = {
  // ---- Barcodes ----
  async findMedicineByBarcode(hospitalId: string, barcode: string, db: Db = prisma) {
    return db.pharmacyMedicine.findFirst({ where: { hospitalId, barcode } });
  },

  async findMedicinesByBarcodes(hospitalId: string, barcodes: string[], db: Db = prisma) {
    return db.pharmacyMedicine.findMany({ where: { hospitalId, barcode: { in: barcodes } }, select: { id: true, barcode: true } });
  },

  async findMedicinesByCodes(branchId: string, codes: string[], db: Db = prisma) {
    return db.pharmacyMedicine.findMany({ where: { branchId, code: { in: codes } }, select: { code: true } });
  },

  // Batches in stock (first to expire first) of one medicine.
  async stockBatchesOf(branchId: string, medicineId: string, db: Db = prisma) {
    return db.pharmacyBatch.findMany({ where: { branchId, medicineId, quantity: { gt: 0 } }, orderBy: [{ expiryDate: 'asc' }, { receivedAt: 'asc' }, { id: 'asc' }], take: 50 });
  },

  async batchesByNumber(branchId: string, batchNumber: string, db: Db = prisma) {
    return db.pharmacyBatch.findMany({
      where: { branchId, batchNumber: { equals: batchNumber, mode: 'insensitive' }, quantity: { gt: 0 } },
      include: { medicine: true },
      orderBy: [{ expiryDate: 'asc' }, { id: 'asc' }],
      take: 20,
    });
  },

  async batchForLabel(branchId: string, id: string, db: Db = prisma) {
    return db.pharmacyBatch.findFirst({ where: { branchId, id }, include: { medicine: true } });
  },

  async createMedicines(rows: Prisma.PharmacyMedicineCreateManyInput[], db: Db = prisma) {
    const { count } = await db.pharmacyMedicine.createMany({ data: rows });
    return count;
  },

  // ---- Price history ----
  async createPriceChanges(rows: Prisma.PharmacyPriceChangeUncheckedCreateInput[], db: Db = prisma) {
    if (rows.length === 0) return;
    await db.pharmacyPriceChange.createMany({ data: rows });
  },

  async listPriceChanges(branchId: string, medicineId: string, page: { page: number; pageSize: number }, db: Db = prisma) {
    const where = { branchId, medicineId };
    const [rows, total] = await Promise.all([
      db.pharmacyPriceChange.findMany({ where, orderBy: [{ changedAt: 'desc' }, { id: 'desc' }], ...skipTake(page) }),
      db.pharmacyPriceChange.count({ where }),
    ]);
    return { rows, total };
  },

  // ---- Price lists ----
  async listPriceLists(branchId: string, query: { isActive?: boolean; search?: string; page: number; pageSize: number }, db: Db = prisma) {
    const where: Prisma.PharmacyPriceListWhereInput = {
      branchId,
      deletedAt: null,
      ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
      ...(query.search ? { name: { contains: query.search, mode: 'insensitive' } } : {}),
    };
    const [rows, total] = await Promise.all([
      db.pharmacyPriceList.findMany({ where, orderBy: [{ name: 'asc' }, { id: 'asc' }], ...skipTake(query), include: { _count: { select: { items: true } } } }),
      db.pharmacyPriceList.count({ where }),
    ]);
    return { rows, total };
  },

  async findPriceList(branchId: string, id: string, db: Db = prisma) {
    return db.pharmacyPriceList.findFirst({ where: { branchId, id, deletedAt: null }, include: { _count: { select: { items: true } } } });
  },

  async findPriceListByName(branchId: string, name: string, db: Db = prisma) {
    return db.pharmacyPriceList.findFirst({ where: { branchId, name, deletedAt: null } });
  },

  async createPriceList(data: Prisma.PharmacyPriceListUncheckedCreateInput, db: Db = prisma) {
    return db.pharmacyPriceList.create({ data });
  },

  async updatePriceList(id: string, data: Prisma.PharmacyPriceListUncheckedUpdateManyInput, version: number, db: Db = prisma) {
    const { count } = await db.pharmacyPriceList.updateMany({ where: { id, deletedAt: null, ...versionWhere(version) }, data: { ...data, ...bumpVersion } });
    return count === 1;
  },

  async softDeletePriceList(id: string, userId: string, db: Db = prisma) {
    const { count } = await db.pharmacyPriceList.updateMany({ where: { id, deletedAt: null }, data: { deletedAt: new Date(), isActive: false, updatedBy: userId, ...bumpVersion } });
    return count === 1;
  },

  async listPriceListItems(priceListId: string, page: { page: number; pageSize: number; search?: string }, db: Db = prisma) {
    const medicine: Prisma.PharmacyMedicineWhereInput | undefined = page.search
      ? { OR: [{ name: { contains: page.search, mode: 'insensitive' } }, { code: { contains: page.search, mode: 'insensitive' } }] }
      : undefined;
    const itemsWhere = { priceListId };
    const rows = await db.pharmacyPriceListItem.findMany({ where: itemsWhere, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], ...skipTake(page) });
    const total = await db.pharmacyPriceListItem.count({ where: itemsWhere });
    const medicines = await db.pharmacyMedicine.findMany({
      where: { id: { in: rows.map((r) => r.medicineId) }, ...(medicine ?? {}) },
      select: { id: true, code: true, name: true, priceMinor: true },
    });
    return { rows, total, medicines: new Map(medicines.map((m) => [m.id, m])) };
  },

  async upsertPriceListItem(
    scope: { hospitalId: string; branchId: string; priceListId: string; medicineId: string },
    data: { priceMinor: number | null; discountPercent: number | null },
    userId: string,
    db: Db = prisma,
  ) {
    return db.pharmacyPriceListItem.upsert({
      where: { priceListId_medicineId: { priceListId: scope.priceListId, medicineId: scope.medicineId } },
      create: { ...scope, ...data, createdBy: userId, updatedBy: userId },
      update: { ...data, updatedBy: userId },
    });
  },

  async deletePriceListItem(priceListId: string, medicineId: string, db: Db = prisma) {
    const { count } = await db.pharmacyPriceListItem.deleteMany({ where: { priceListId, medicineId } });
    return count === 1;
  },

  // The overrides of one price list for the medicines being sold.
  async priceListItemsFor(priceListId: string, medicineIds: string[], db: Db = prisma) {
    return db.pharmacyPriceListItem.findMany({ where: { priceListId, medicineId: { in: medicineIds } } });
  },

  // ---- Schemes ----
  async listSchemes(branchId: string, query: { medicineId?: string; isActive?: boolean; page: number; pageSize: number }, db: Db = prisma) {
    const where: Prisma.PharmacySchemeWhereInput = {
      branchId,
      deletedAt: null,
      ...(query.medicineId ? { medicineId: query.medicineId } : {}),
      ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
    };
    const [rows, total] = await Promise.all([
      db.pharmacyScheme.findMany({ where, orderBy: [{ fromDate: 'desc' }, { id: 'asc' }], ...skipTake(query) }),
      db.pharmacyScheme.count({ where }),
    ]);
    return { rows, total };
  },

  async findScheme(branchId: string, id: string, db: Db = prisma) {
    return db.pharmacyScheme.findFirst({ where: { branchId, id, deletedAt: null } });
  },

  async createScheme(data: Prisma.PharmacySchemeUncheckedCreateInput, db: Db = prisma) {
    return db.pharmacyScheme.create({ data });
  },

  async updateScheme(id: string, data: Prisma.PharmacySchemeUncheckedUpdateManyInput, version: number, db: Db = prisma) {
    const { count } = await db.pharmacyScheme.updateMany({ where: { id, deletedAt: null, ...versionWhere(version) }, data: { ...data, ...bumpVersion } });
    return count === 1;
  },

  async softDeleteScheme(id: string, userId: string, db: Db = prisma) {
    const { count } = await db.pharmacyScheme.updateMany({ where: { id, deletedAt: null }, data: { deletedAt: new Date(), isActive: false, updatedBy: userId, ...bumpVersion } });
    return count === 1;
  },

  // Schemes running on `today` for the medicines being sold.
  async activeSchemesFor(branchId: string, medicineIds: string[], today: Date, db: Db = prisma) {
    return db.pharmacyScheme.findMany({
      where: { branchId, medicineId: { in: medicineIds }, isActive: true, deletedAt: null, fromDate: { lte: today }, OR: [{ toDate: null }, { toDate: { gte: today } }] },
    });
  },

  async medicineNames(branchId: string, ids: string[], db: Db = prisma) {
    const rows = await db.pharmacyMedicine.findMany({ where: { branchId, id: { in: ids } }, select: { id: true, code: true, name: true } });
    return new Map(rows.map((m) => [m.id, m]));
  },
};
