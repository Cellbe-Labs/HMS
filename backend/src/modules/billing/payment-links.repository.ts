import { bumpVersion, versionWhere } from '../../common/optimistic-lock.ts';
import { prisma, type Db, type Prisma } from '../../database/client.ts';

export const paymentLinksRepository = {
  async listForBill(branchId: string, billId: string, db: Db = prisma) {
    return db.billingPaymentLink.findMany({ where: { branchId, billId }, orderBy: { createdAt: 'desc' } });
  },

  async findLink(branchId: string, id: string, db: Db = prisma) {
    return db.billingPaymentLink.findFirst({ where: { branchId, id } });
  },

  // A link still open on the bill (not paid, cancelled or past its expiry).
  async findOpenForBill(branchId: string, billId: string, now: Date, db: Db) {
    return db.billingPaymentLink.findFirst({ where: { branchId, billId, status: 'CREATED', expiresAt: { gt: now } } });
  },

  async createLink(data: Prisma.BillingPaymentLinkUncheckedCreateInput, db: Db) {
    return db.billingPaymentLink.create({ data });
  },

  // Moves an open link on, at the version loaded; false when someone else got there first.
  async closeLink(id: string, expectedVersion: number, data: Prisma.BillingPaymentLinkUncheckedUpdateManyInput, db: Db) {
    const { count } = await db.billingPaymentLink.updateMany({ where: { id, status: 'CREATED', ...versionWhere(expectedVersion) }, data: { ...data, ...bumpVersion } });
    return count === 1;
  },

};
