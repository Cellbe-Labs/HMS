import { bumpVersion, versionWhere } from '../../common/optimistic-lock.ts';
import { prisma, type Db, type Prisma } from '../../database/client.ts';

export const refundRequestsRepository = {
  async create(data: Prisma.BillingRefundRequestUncheckedCreateInput, db: Db = prisma) {
    return db.billingRefundRequest.create({ data });
  },

  async find(branchId: string, id: string, db: Db = prisma) {
    return db.billingRefundRequest.findFirst({ where: { id, branchId } });
  },

  // Oldest first, so the queue is worked in order. Capped: the queue is short.
  async listRequested(branchId: string, limit: number) {
    return prisma.billingRefundRequest.findMany({ where: { branchId, status: { in: ['REQUESTED', 'APPROVED'] } }, orderBy: { createdAt: 'asc' }, take: limit });
  },

  // Moves a request on, at the version loaded and from the status expected; false when someone else got there first.
  async move(id: string, from: 'REQUESTED' | 'APPROVED', expectedVersion: number, data: Prisma.BillingRefundRequestUncheckedUpdateManyInput, db: Db) {
    const { count } = await db.billingRefundRequest.updateMany({ where: { id, status: from, ...versionWhere(expectedVersion) }, data: { ...data, ...bumpVersion } });
    return count === 1;
  },

  // A bill's open refund requests (not yet paid or rejected), so two cannot ask for the same money.
  async openAmountFor(branchId: string, billId: string | null, patientId: string, db: Db = prisma) {
    const sum = await db.billingRefundRequest.aggregate({
      _sum: { amountMinor: true },
      where: { branchId, status: { in: ['REQUESTED', 'APPROVED'] }, ...(billId ? { billId } : { billId: null, patientId }) },
    });
    return sum._sum.amountMinor ?? 0;
  },

  // Discounted drafts wait for someone who may approve discounts to finalise them.
  async discountedDrafts(branchId: string, limit: number) {
    return prisma.billingBill.findMany({ where: { branchId, status: 'DRAFT', discountMinor: { gt: 0 } }, orderBy: { createdAt: 'asc' }, take: limit });
  },
};
