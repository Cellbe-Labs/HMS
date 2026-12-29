import { Prisma, type PharmacyPurchaseOrderStatus } from '../../database/generated/client.ts';
import { prisma, type Db } from '../../database/client.ts';
import { bumpVersion } from '../../common/optimistic-lock.ts';
import { orderByFor, skipTake } from '../../common/pagination.ts';
import type { ListPaymentsQuery, ListPurchaseOrdersQuery, ReorderSuggestionsQuery } from './pharmacy.procurement.schemas.ts';

const orderLines = {
  lines: { orderBy: { createdAt: 'asc' as const }, include: { medicine: { select: { id: true, code: true, name: true, unit: true } } } },
};

export const procurementRepository = {
  // ---- Purchase orders ------------------------------------------------------

  async listOrders(branchId: string, query: ListPurchaseOrdersQuery, db: Db = prisma) {
    const where: Prisma.PharmacyPurchaseOrderWhereInput = {
      branchId,
      deletedAt: null,
      status: query.status,
      supplierId: query.supplierId,
      ...(query.search ? { orderNumber: { contains: query.search, mode: 'insensitive' } } : {}),
    };
    const [rows, total] = await Promise.all([
      db.pharmacyPurchaseOrder.findMany({
        where,
        orderBy: orderByFor<string, Prisma.PharmacyPurchaseOrderOrderByWithRelationInput>(
          query.sort,
          { createdAt: (d) => ({ createdAt: d }), orderNumber: (d) => ({ orderNumber: d }) },
          [{ createdAt: 'desc' }, { id: 'desc' }],
        ),
        ...skipTake(query),
        include: { _count: { select: { lines: true } } },
      }),
      db.pharmacyPurchaseOrder.count({ where }),
    ]);
    return { rows, total };
  },

  async findOrderById(branchId: string, id: string, db: Db = prisma) {
    return db.pharmacyPurchaseOrder.findFirst({ where: { branchId, id, deletedAt: null }, include: orderLines });
  },

  async createOrder(data: Prisma.PharmacyPurchaseOrderUncheckedCreateInput, lines: Prisma.PharmacyPurchaseOrderLineUncheckedCreateWithoutOrderInput[], db: Db = prisma) {
    return db.pharmacyPurchaseOrder.create({ data: { ...data, lines: { create: lines } } });
  },

  // Moves or edits an order only at the version the user saw, and only from `from`. False when not.
  async claimOrder(id: string, version: number, from: readonly PharmacyPurchaseOrderStatus[], data: Prisma.PharmacyPurchaseOrderUncheckedUpdateManyInput, db: Db) {
    const { count } = await db.pharmacyPurchaseOrder.updateMany({
      where: { id, version, deletedAt: null, status: { in: [...from] } },
      data: { ...data, ...bumpVersion },
    });
    return count === 1;
  },

  async replaceOrderLines(orderId: string, lines: Prisma.PharmacyPurchaseOrderLineUncheckedCreateWithoutOrderInput[], db: Db) {
    await db.pharmacyPurchaseOrderLine.deleteMany({ where: { orderId } });
    await db.pharmacyPurchaseOrderLine.createMany({ data: lines.map((l) => ({ ...l, orderId })) });
  },

  async receiveOnOrder(orderId: string, medicineId: string, delta: number, db: Db) {
    const line = await db.pharmacyPurchaseOrderLine.findFirst({ where: { orderId, medicineId }, orderBy: { createdAt: 'asc' } });
    if (!line) return;
    await db.pharmacyPurchaseOrderLine.update({ where: { id: line.id }, data: { receivedQuantity: Math.max(0, line.receivedQuantity + delta) } });
  },

  async orderLineTotals(orderId: string, db: Db) {
    return db.pharmacyPurchaseOrderLine.findMany({ where: { orderId }, select: { quantity: true, receivedQuantity: true } });
  },

  // ---- Goods received: header, reversal --------------------------------------

  async claimPurchase(id: string, version: number, data: Prisma.PharmacyPurchaseUncheckedUpdateManyInput, db: Db) {
    const { count } = await db.pharmacyPurchase.updateMany({
      where: { id, version, status: 'ACTIVE' },
      data: { ...data, ...bumpVersion },
    });
    return count === 1;
  },

  async openReturnsOfPurchase(purchaseId: string, db: Db = prisma) {
    return db.pharmacySupplierReturn.count({ where: { purchaseId, deletedAt: null } });
  },

  async batchesOfPurchase(purchaseId: string, db: Db = prisma) {
    return db.pharmacyBatch.findMany({ where: { purchaseId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  },

  async purchaseNumbers(ids: string[], db: Db = prisma) {
    const rows = await db.pharmacyPurchase.findMany({ where: { id: { in: ids } }, select: { id: true, purchaseNumber: true } });
    return new Map(rows.map((r) => [r.id, r.purchaseNumber]));
  },

  // ---- Payables ---------------------------------------------------------------

  // One row per supplier: invoiced, paid and credited, so outstanding = invoiced - paid - credited.
  async supplierBalances(branchId: string, supplierId?: string, db: Db = prisma) {
    const supplier = supplierId ? { supplierId } : {};
    const [bills, paid, credited] = await Promise.all([
      db.pharmacyPurchase.groupBy({ by: ['supplierId'], where: { branchId, status: 'ACTIVE', ...supplier }, _sum: { totalMinor: true } }),
      db.pharmacySupplierPayment.groupBy({ by: ['supplierId'], where: { branchId, deletedAt: null, ...supplier }, _sum: { amountMinor: true } }),
      db.pharmacySupplierReturn.groupBy({ by: ['supplierId'], where: { branchId, status: 'CREDITED', deletedAt: null, ...supplier }, _sum: { creditAmountMinor: true } }),
    ]);
    const out = new Map<string, { invoiced: number; paid: number; credited: number }>();
    const row = (id: string) => out.get(id) ?? out.set(id, { invoiced: 0, paid: 0, credited: 0 }).get(id)!;
    for (const b of bills) row(b.supplierId).invoiced = b._sum.totalMinor ?? 0;
    for (const p of paid) row(p.supplierId).paid = p._sum.amountMinor ?? 0;
    for (const c of credited) row(c.supplierId).credited = c._sum.creditAmountMinor ?? 0;
    return out;
  },

  async invoicesOf(branchId: string, supplierIds: string[], db: Db = prisma) {
    return db.pharmacyPurchase.findMany({
      where: { branchId, status: 'ACTIVE', supplierId: { in: supplierIds } },
      select: { id: true, supplierId: true, purchaseNumber: true, invoiceDate: true, receivedAt: true, totalMinor: true, supplierInvoiceNumber: true },
      orderBy: [{ receivedAt: 'asc' }, { id: 'asc' }],
    });
  },

  async paymentsOfPurchase(purchaseId: string, db: Db = prisma) {
    const r = await db.pharmacySupplierPayment.aggregate({ where: { purchaseId, deletedAt: null }, _sum: { amountMinor: true } });
    return r._sum.amountMinor ?? 0;
  },

  async listPayments(branchId: string, query: ListPaymentsQuery, db: Db = prisma) {
    const where: Prisma.PharmacySupplierPaymentWhereInput = {
      branchId,
      deletedAt: null,
      supplierId: query.supplierId,
      ...(query.search ? { OR: [{ paymentNumber: { contains: query.search, mode: 'insensitive' } }, { reference: { contains: query.search, mode: 'insensitive' } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      db.pharmacySupplierPayment.findMany({ where, orderBy: [{ paidOn: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }], ...skipTake(query) }),
      db.pharmacySupplierPayment.count({ where }),
    ]);
    return { rows, total };
  },

  async createPayment(data: Prisma.PharmacySupplierPaymentUncheckedCreateInput, db: Db = prisma) {
    return db.pharmacySupplierPayment.create({ data });
  },

  async paymentsOf(branchId: string, supplierId: string, db: Db = prisma) {
    return db.pharmacySupplierPayment.findMany({ where: { branchId, supplierId, deletedAt: null }, orderBy: [{ paidOn: 'asc' }, { createdAt: 'asc' }] });
  },

  async creditedReturnsOf(branchId: string, supplierId: string, db: Db = prisma) {
    return db.pharmacySupplierReturn.findMany({
      where: { branchId, supplierId, status: 'CREDITED', deletedAt: null },
      select: { returnNumber: true, debitNoteNumber: true, creditNoteNumber: true, creditAmountMinor: true, creditedAt: true },
      orderBy: { creditedAt: 'asc' },
    });
  },

  // ---- Reorder suggestions ------------------------------------------------------

  // Active medicines whose stock plus what open orders still expect is at or below the reorder
  // level, the largest shortfall first. Quantity to order fills up to the maximum level.
  async reorderSuggestions(branchId: string, query: ReorderSuggestionsQuery, db: Db = prisma) {
    const search = query.search ? Prisma.sql`AND (m.name ILIKE ${`%${query.search}%`} OR m.code ILIKE ${`%${query.search}%`})` : Prisma.empty;
    const base = Prisma.sql`
      FROM pharmacy.pharmacy_medicine m
      LEFT JOIN (
        SELECT l.medicine_id, SUM(l.quantity - l.received_quantity)::int AS on_order
        FROM pharmacy.pharmacy_purchase_order_line l
        JOIN pharmacy.pharmacy_purchase_order o ON o.id = l.order_id
        WHERE o.branch_id = ${branchId}::uuid AND o.deleted_at IS NULL AND o.status IN ('APPROVED', 'SENT', 'PARTLY_RECEIVED') AND l.quantity > l.received_quantity
        GROUP BY l.medicine_id
      ) oo ON oo.medicine_id = m.id
      WHERE m.branch_id = ${branchId}::uuid AND m.deleted_at IS NULL AND m.is_active
        AND m.reorder_level > 0 AND m.quantity_on_hand + COALESCE(oo.on_order, 0) <= m.reorder_level ${search}`;
    const [rows, count] = await Promise.all([
      db.$queryRaw<
        { id: string; code: string; name: string; unit: string; quantity_on_hand: number; reorder_level: number; max_level: number | null; lead_time_days: number | null; on_order: number; last_cost: number | null }[]
      >`
        SELECT m.id, m.code, m.name, m.unit, m.quantity_on_hand, m.reorder_level, m.max_level, m.lead_time_days,
               COALESCE(oo.on_order, 0) AS on_order,
               (SELECT b.unit_cost_minor FROM pharmacy.pharmacy_batch b WHERE b.medicine_id = m.id ORDER BY b.received_at DESC LIMIT 1) AS last_cost
        ${base}
        ORDER BY (m.quantity_on_hand + COALESCE(oo.on_order, 0) - m.reorder_level) ASC, m.name ASC
        LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}`,
      db.$queryRaw<{ total: bigint }[]>`SELECT COUNT(*)::bigint AS total ${base}`,
    ]);
    return { rows, total: Number(count[0]?.total ?? 0n) };
  },
};
