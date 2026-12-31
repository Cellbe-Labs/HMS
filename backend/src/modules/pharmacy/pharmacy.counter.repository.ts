import type { Prisma } from '../../database/generated/client.ts';
import { prisma, type Db } from '../../database/client.ts';
import { bumpVersion, versionWhere } from '../../common/optimistic-lock.ts';

// Counter billing (step 2): how a sale was paid, sales set aside to resume, counter settings and
// the credit-note view of a return. Only this repository touches these tables.
export const counterRepository = {
  // ---- Payments ----
  async createPayments(rows: Prisma.PharmacySalePaymentUncheckedCreateInput[], db: Db = prisma) {
    if (rows.length === 0) return;
    await db.pharmacySalePayment.createMany({ data: rows });
  },

  async paymentsOfSale(saleId: string, db: Db = prisma) {
    return db.pharmacySalePayment.findMany({ where: { saleId }, orderBy: { createdAt: 'asc' }, select: { mode: true, amountMinor: true, reference: true } });
  },

  // ---- Held sales ----
  async createHeld(data: Prisma.PharmacyHeldSaleUncheckedCreateInput, db: Db = prisma) {
    return db.pharmacyHeldSale.create({ data });
  },

  async listHeld(branchId: string, userId: string, now: Date, db: Db = prisma) {
    return db.pharmacyHeldSale.findMany({
      where: { branchId, userId, expiresAt: { gt: now } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  },

  async findHeld(branchId: string, userId: string, id: string, db: Db = prisma) {
    return db.pharmacyHeldSale.findFirst({ where: { branchId, userId, id } });
  },

  async deleteHeld(branchId: string, userId: string, id: string, db: Db = prisma) {
    const { count } = await db.pharmacyHeldSale.deleteMany({ where: { branchId, userId, id } });
    return count === 1;
  },

  async deleteExpiredHeld(branchId: string, now: Date, db: Db = prisma) {
    await db.pharmacyHeldSale.deleteMany({ where: { branchId, expiresAt: { lte: now } } });
  },

  // ---- Settings ----
  async findSettings(hospitalId: string, db: Db = prisma) {
    return db.pharmacySetting.findUnique({ where: { hospitalId } });
  },

  async createSettings(data: Prisma.PharmacySettingUncheckedCreateInput, db: Db = prisma) {
    return db.pharmacySetting.create({ data });
  },

  async updateSettings(hospitalId: string, data: { maxDiscountPercent: number; invoiceTerms: string | null; priceSource: 'MEDICINE_PRICE' | 'BATCH_MRP'; mrpIncludesGst: boolean; marginFloorPercent: number; maxRefills: number; updatedBy: string }, version: number, db: Db = prisma) {
    const { count } = await db.pharmacySetting.updateMany({ where: { hospitalId, ...versionWhere(version) }, data: { ...data, ...bumpVersion } });
    return count === 1;
  },

  // ---- Returns (for the credit note) ----
  async findReturnById(branchId: string, id: string, db: Db = prisma) {
    return db.pharmacyReturn.findFirst({
      where: { branchId, id },
      include: {
        sale: { select: { saleNumber: true, billId: true } },
        lines: { include: { medicine: { select: { id: true, name: true } }, batch: { select: { id: true, batchNumber: true } } } },
      },
    });
  },
};
