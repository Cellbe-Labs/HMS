// Pharmacy procurement, step 4: purchase orders, the supplier view, supplier payments with
// ageing and statements, and reorder suggestions. Goods received notes are in pharmacy.grn.service.ts.
import { auditService } from '../../audit/index.ts';
import { businessRule, notFound } from '../../common/errors.ts';
import { publish } from '../../common/events.ts';
import { assertVersion, staleRecord } from '../../common/optimistic-lock.ts';
import { toPage, type PaginationQuery } from '../../common/pagination.ts';
import { prisma, type Db } from '../../database/client.ts';
import { usersService } from '../auth/index.ts';
import { inventoryService } from '../inventory/index.ts';
import { settingsService } from '../settings/index.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { pharmacyRepository as repo } from './pharmacy.repository.ts';
import { procurementRepository as proc } from './pharmacy.procurement.repository.ts';
import { stamp, scope, dayOf, hospitalToday } from './pharmacy.shared.ts';
import type {
  CancelPurchaseOrderBody,
  CreatePaymentBody,
  CreatePurchaseOrderBody,
  ListPaymentsQuery,
  ListPurchaseOrdersQuery,
  ListSuppliersQuery,
  OrderVersionBody,
  ReorderSuggestionsQuery,
  StatementQuery,
  UpdatePurchaseOrderBody,
  UpdateSupplierBody,
} from './pharmacy.procurement.schemas.ts';

type Order = NonNullable<Awaited<ReturnType<typeof proc.findOrderById>>>;
type Supplier = NonNullable<Awaited<ReturnType<typeof inventoryService.findSupplier>>>;

const rupees = (minor: number) => `₹${(minor / 100).toFixed(2)}`;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const utcDay = (day: string) => new Date(`${day}T00:00:00.000Z`);

export interface Ageing {
  outstandingMinor: number;
  bucket0to30Minor: number;
  bucket31to60Minor: number;
  bucket61to90Minor: number;
  bucket90PlusMinor: number;
}
const emptyAgeing = (): Ageing => ({ outstandingMinor: 0, bucket0to30Minor: 0, bucket31to60Minor: 0, bucket61to90Minor: 0, bucket90PlusMinor: 0 });

// What each invoice still owes (oldest first). Payments made against one GRN clear it first; the
// rest of what was paid, and credited returns, clear the oldest invoices first.
export function openInvoices(invoices: { id: string; day: string; totalMinor: number }[], specificPaid: Map<string, number>, poolMinor: number) {
  let pool = poolMinor;
  return invoices.map((inv) => {
    let owed = Math.max(0, inv.totalMinor - (specificPaid.get(inv.id) ?? 0));
    const take = Math.min(owed, pool);
    owed -= take;
    pool -= take;
    return { ...inv, owedMinor: owed };
  });
}

export function ageInvoices(open: { day: string; owedMinor: number }[], today: string): Ageing {
  const out = emptyAgeing();
  for (const inv of open) {
    if (inv.owedMinor <= 0) continue;
    const age = daysBetween(inv.day, today);
    out.outstandingMinor += inv.owedMinor;
    if (age <= 30) out.bucket0to30Minor += inv.owedMinor;
    else if (age <= 60) out.bucket31to60Minor += inv.owedMinor;
    else if (age <= 90) out.bucket61to90Minor += inv.owedMinor;
    else out.bucket90PlusMinor += inv.owedMinor;
  }
  return out;
}

export const procurementService = {
  // ---- Purchase orders -------------------------------------------------------

  async listPurchaseOrders(ctx: AuthedContext, query: ListPurchaseOrdersQuery) {
    const { rows, total } = await proc.listOrders(ctx.user.branchId, query);
    const names = await supplierMap(ctx, rows.map((r) => r.supplierId));
    return toPage(
      rows.map((r) => ({
        id: r.id,
        orderNumber: r.orderNumber,
        supplierId: r.supplierId,
        supplierName: names.get(r.supplierId)?.name ?? 'Supplier',
        status: r.status,
        expectedDate: r.expectedDate ? dayOf(r.expectedDate) : null,
        totalMinor: r.totalMinor,
        lineCount: r._count.lines,
        createdAt: r.createdAt.toISOString(),
      })),
      total,
      query,
    );
  },

  async getPurchaseOrder(ctx: AuthedContext, id: string, db: Db = prisma) {
    const order = await proc.findOrderById(ctx.user.branchId, id, db);
    if (!order) throw notFound('Purchase order');
    return orderDetail(ctx, order, db);
  },

  async createPurchaseOrder(ctx: AuthedContext, input: CreatePurchaseOrderBody) {
    const supplier = await activeSupplier(ctx, input.supplierId);
    const lines = await checkedLines(ctx, input.lines);
    return prisma.$transaction(async (tx) => {
      const orderNumber = await settingsService.nextId(ctx, 'pharmacy_purchase_order', tx);
      const order = await proc.createOrder(
        { ...scope(ctx), ...stamp(ctx), orderNumber, supplierId: supplier.id, expectedDate: input.expectedDate ? utcDay(input.expectedDate) : null, note: input.note, totalMinor: lines.reduce((s, l) => s + l.lineTotalMinor, 0) },
        lines.map((l) => ({ ...scope(ctx), ...l })),
        tx,
      );
      await auditService.record(ctx, { action: 'create', entity: 'pharmacy_purchase_order', entityId: order.id, summary: `Drafted purchase order ${orderNumber} to ${supplier.name} (${lines.length} lines, ${rupees(order.totalMinor)})` }, tx);
      return this.getPurchaseOrder(ctx, order.id, tx);
    });
  },

  async updatePurchaseOrder(ctx: AuthedContext, id: string, input: UpdatePurchaseOrderBody) {
    const order = await proc.findOrderById(ctx.user.branchId, id);
    if (!order) throw notFound('Purchase order');
    if (order.status !== 'DRAFT') throw businessRule('ORDER_NOT_DRAFT', `${order.orderNumber} has been approved and can no longer change. Cancel it and make a new one.`);
    assertVersion('purchase order', order, input.version);
    const supplier = await activeSupplier(ctx, input.supplierId);
    const lines = await checkedLines(ctx, input.lines);
    return prisma.$transaction(async (tx) => {
      const ok = await proc.claimOrder(
        id,
        input.version,
        ['DRAFT'],
        { supplierId: supplier.id, expectedDate: input.expectedDate ? utcDay(input.expectedDate) : null, note: input.note, totalMinor: lines.reduce((s, l) => s + l.lineTotalMinor, 0), updatedBy: ctx.user.id },
        tx,
      );
      if (!ok) throw staleRecord('purchase order');
      await proc.replaceOrderLines(id, lines.map((l) => ({ ...scope(ctx), ...l })), tx);
      await auditService.record(ctx, { action: 'update', entity: 'pharmacy_purchase_order', entityId: id, summary: `Changed draft purchase order ${order.orderNumber}` }, tx);
      return this.getPurchaseOrder(ctx, id, tx);
    });
  },

  async approvePurchaseOrder(ctx: AuthedContext, id: string, input: OrderVersionBody) {
    const order = await proc.findOrderById(ctx.user.branchId, id);
    if (!order) throw notFound('Purchase order');
    if (order.status !== 'DRAFT') throw businessRule('ORDER_NOT_DRAFT', `${order.orderNumber} is not a draft.`);
    // Four eyes: whoever drafted the order cannot approve it.
    if (order.createdBy === ctx.user.id) throw businessRule('SAME_PERSON_APPROVE', 'You drafted this purchase order. Someone else must approve it.');
    assertVersion('purchase order', order, input.version);
    return moveOrder(ctx, order, ['DRAFT'], { status: 'APPROVED', approvedAt: new Date(), approvedBy: ctx.user.id }, `Approved purchase order ${order.orderNumber}`);
  },

  async sendPurchaseOrder(ctx: AuthedContext, id: string, input: OrderVersionBody) {
    const order = await proc.findOrderById(ctx.user.branchId, id);
    if (!order) throw notFound('Purchase order');
    if (order.status !== 'APPROVED') throw businessRule('ORDER_NOT_APPROVED', `${order.orderNumber} must be approved before it is sent.`);
    assertVersion('purchase order', order, input.version);
    return moveOrder(ctx, order, ['APPROVED'], { status: 'SENT', sentAt: new Date() }, `Marked purchase order ${order.orderNumber} sent to the supplier`);
  },

  async cancelPurchaseOrder(ctx: AuthedContext, id: string, input: CancelPurchaseOrderBody) {
    const order = await proc.findOrderById(ctx.user.branchId, id);
    if (!order) throw notFound('Purchase order');
    if (!['DRAFT', 'APPROVED', 'SENT'].includes(order.status) || order.lines.some((l) => l.receivedQuantity > 0)) {
      throw businessRule('ORDER_NOT_CANCELLABLE', `${order.orderNumber} cannot be cancelled: stock has been received against it or it is already closed.`);
    }
    assertVersion('purchase order', order, input.version);
    return moveOrder(ctx, order, ['DRAFT', 'APPROVED', 'SENT'], { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: input.reason }, `Cancelled purchase order ${order.orderNumber}: ${input.reason}`);
  },

  // ---- Suppliers (the store's list, seen from pharmacy) -------------------------

  async listPharmacySuppliers(ctx: AuthedContext, query: ListSuppliersQuery) {
    const page = await inventoryService.listSuppliers(ctx, { page: query.page, pageSize: query.pageSize, search: query.search, isActive: undefined, sort: undefined });
    return {
      data: page.data.map((s) => ({ id: s.id, name: s.name, phone: s.phone, gstin: s.gstin, drugLicenceNumber: s.drugLicenceNumber, paymentTermsDays: s.paymentTermsDays, isActive: s.isActive })),
      meta: page.meta,
    };
  },

  async getPharmacySupplier(ctx: AuthedContext, id: string) {
    const supplier = await inventoryService.findSupplier(ctx.user.hospitalId, id);
    if (!supplier) throw notFound('Supplier');
    const [{ day }, balances, last] = await Promise.all([
      hospitalToday(ctx),
      proc.supplierBalances(ctx.user.branchId, id),
      prisma.pharmacyPurchase.findFirst({ where: { branchId: ctx.user.branchId, supplierId: id, status: 'ACTIVE' }, orderBy: { receivedAt: 'desc' }, select: { receivedAt: true } }),
    ]);
    const ageing = (await ageingOf(ctx, [id], day, balances)).get(id) ?? emptyAgeing();
    return {
      id: supplier.id,
      name: supplier.name,
      phone: supplier.phone,
      gstin: supplier.gstin,
      drugLicenceNumber: supplier.drugLicenceNumber,
      paymentTermsDays: supplier.paymentTermsDays,
      isActive: supplier.isActive,
      ...ageing,
      contactPerson: supplier.contactPerson,
      email: supplier.email,
      address: supplier.address,
      city: supplier.city,
      state: supplier.state,
      postalCode: supplier.postalCode,
      lastPurchaseAt: last?.receivedAt.toISOString() ?? null,
      version: supplier.version,
    };
  },

  // Saved on the store's supplier record through the inventory service, so there is one list.
  async updatePharmacySupplier(ctx: AuthedContext, id: string, input: UpdateSupplierBody) {
    await inventoryService.updateSupplier(ctx, id, input);
    return this.getPharmacySupplier(ctx, id);
  },

  // ---- Payables, payments, statement -------------------------------------------

  async listPayables(ctx: AuthedContext, query: PaginationQuery) {
    const [{ day }, balances] = await Promise.all([hospitalToday(ctx), proc.supplierBalances(ctx.user.branchId)]);
    const owing = [...balances.entries()].filter(([, b]) => b.invoiced - b.paid - b.credited > 0).map(([id]) => id);
    const [ageings, names] = await Promise.all([ageingOf(ctx, owing, day, balances), supplierMap(ctx, owing)]);
    const search = query.search?.toLowerCase();
    const rows = owing
      .map((supplierId) => ({
        supplierId,
        supplierName: names.get(supplierId)?.name ?? 'Supplier',
        paymentTermsDays: names.get(supplierId)?.paymentTermsDays ?? null,
        ...(ageings.get(supplierId) ?? emptyAgeing()),
      }))
      .filter((r) => r.outstandingMinor > 0 && (!search || r.supplierName.toLowerCase().includes(search)))
      .sort((a, b) => b.outstandingMinor - a.outstandingMinor || a.supplierName.localeCompare(b.supplierName));
    const summary = rows.reduce(
      (s, r) => ({
        outstandingMinor: s.outstandingMinor + r.outstandingMinor,
        bucket0to30Minor: s.bucket0to30Minor + r.bucket0to30Minor,
        bucket31to60Minor: s.bucket31to60Minor + r.bucket31to60Minor,
        bucket61to90Minor: s.bucket61to90Minor + r.bucket61to90Minor,
        bucket90PlusMinor: s.bucket90PlusMinor + r.bucket90PlusMinor,
      }),
      emptyAgeing(),
    );
    const start = (query.page - 1) * query.pageSize;
    return { ...toPage(rows.slice(start, start + query.pageSize), rows.length, query), summary };
  },

  async listPayments(ctx: AuthedContext, query: ListPaymentsQuery) {
    const { rows, total } = await proc.listPayments(ctx.user.branchId, query);
    const [names, users, numbers] = await Promise.all([
      supplierMap(ctx, rows.map((r) => r.supplierId)),
      usersService.names(ctx, rows.map((r) => r.createdBy)),
      proc.purchaseNumbers(rows.flatMap((r) => (r.purchaseId ? [r.purchaseId] : []))),
    ]);
    return toPage(
      rows.map((r) => ({
        id: r.id,
        paymentNumber: r.paymentNumber,
        supplierId: r.supplierId,
        supplierName: names.get(r.supplierId)?.name ?? 'Supplier',
        purchaseId: r.purchaseId,
        purchaseNumber: r.purchaseId ? (numbers.get(r.purchaseId) ?? null) : null,
        amountMinor: r.amountMinor,
        mode: r.mode,
        reference: r.reference,
        paidOn: dayOf(r.paidOn),
        note: r.note,
        recordedByName: r.createdBy ? (users.get(r.createdBy) ?? null) : null,
      })),
      total,
      query,
    );
  },

  async createPayment(ctx: AuthedContext, input: CreatePaymentBody) {
    const supplier = await inventoryService.findSupplier(ctx.user.hospitalId, input.supplierId);
    if (!supplier) throw notFound('Supplier');
    return prisma.$transaction(async (tx) => {
      // The supplier row is the lock: two payments for one supplier run one after the other.
      await tx.$queryRaw`SELECT id FROM inventory.inventory_supplier WHERE id = ${input.supplierId}::uuid FOR UPDATE`;
      const balance = (await proc.supplierBalances(ctx.user.branchId, input.supplierId, tx)).get(input.supplierId) ?? { invoiced: 0, paid: 0, credited: 0 };
      const outstanding = balance.invoiced - balance.paid - balance.credited;
      let purchaseNumber: string | null = null;
      if (input.purchaseId) {
        const purchase = await tx.pharmacyPurchase.findFirst({ where: { id: input.purchaseId, branchId: ctx.user.branchId } });
        if (!purchase || purchase.supplierId !== input.supplierId || purchase.status !== 'ACTIVE') throw businessRule('INVALID_PURCHASE', 'Choose a goods received note of this supplier that has not been reversed.');
        const owed = purchase.totalMinor - (await proc.paymentsOfPurchase(purchase.id, tx));
        if (input.amountMinor > owed) throw businessRule('OVERPAYMENT', `Only ${rupees(Math.max(owed, 0))} is still owed on ${purchase.purchaseNumber}.`);
        purchaseNumber = purchase.purchaseNumber;
      }
      if (input.amountMinor > outstanding) throw businessRule('OVERPAYMENT', `${supplier.name} is owed ${rupees(Math.max(outstanding, 0))}. A payment cannot be more than that.`);
      const paymentNumber = await settingsService.nextId(ctx, 'pharmacy_supplier_payment', tx);
      const payment = await proc.createPayment(
        { ...scope(ctx), ...stamp(ctx), paymentNumber, supplierId: input.supplierId, purchaseId: input.purchaseId, amountMinor: input.amountMinor, mode: input.mode, reference: input.reference, paidOn: utcDay(input.paidOn), note: input.note },
        tx,
      );
      await auditService.record(ctx, { action: 'create', entity: 'pharmacy_supplier_payment', entityId: payment.id, summary: `Paid ${supplier.name} ${rupees(input.amountMinor)} by ${input.mode.toLowerCase()} (${paymentNumber})` }, tx);
      await publish(
        ctx,
        { name: 'PharmacySupplierPaymentMade', paymentId: payment.id, paymentNumber, supplierId: payment.supplierId, amountMinor: payment.amountMinor, mode: payment.mode, paidOn: input.paidOn, branchId: ctx.user.branchId, hospitalId: ctx.user.hospitalId },
        tx,
      );
      return {
        id: payment.id,
        paymentNumber,
        supplierId: payment.supplierId,
        supplierName: supplier.name,
        purchaseId: payment.purchaseId,
        purchaseNumber,
        amountMinor: payment.amountMinor,
        mode: payment.mode,
        reference: payment.reference,
        paidOn: dayOf(payment.paidOn),
        note: payment.note,
        recordedByName: ctx.user.name,
      };
    });
  },

  async supplierStatement(ctx: AuthedContext, id: string, query: StatementQuery) {
    const supplier = await inventoryService.findSupplier(ctx.user.hospitalId, id);
    if (!supplier) throw notFound('Supplier');
    const [invoices, payments, returns] = await Promise.all([proc.invoicesOf(ctx.user.branchId, [id]), proc.paymentsOf(ctx.user.branchId, id), proc.creditedReturnsOf(ctx.user.branchId, id)]);
    type Entry = { date: string; kind: 'INVOICE' | 'PAYMENT' | 'RETURN'; reference: string; description: string; debitMinor: number; creditMinor: number };
    const all: Entry[] = [
      ...invoices.map((i): Entry => ({ date: dayOf(i.invoiceDate ?? i.receivedAt), kind: 'INVOICE', reference: i.purchaseNumber, description: i.supplierInvoiceNumber ? `Invoice ${i.supplierInvoiceNumber}` : 'Goods received', debitMinor: i.totalMinor, creditMinor: 0 })),
      ...payments.map((p): Entry => ({ date: dayOf(p.paidOn), kind: 'PAYMENT', reference: p.paymentNumber, description: `Paid by ${p.mode.toLowerCase()}${p.reference ? ` ${p.reference}` : ''}`, debitMinor: 0, creditMinor: p.amountMinor })),
      ...returns.map((r): Entry => ({ date: dayOf(r.creditedAt!), kind: 'RETURN', reference: r.debitNoteNumber ?? r.returnNumber, description: `Credit for returned stock${r.creditNoteNumber ? `, credit note ${r.creditNoteNumber}` : ''}`, debitMinor: 0, creditMinor: r.creditAmountMinor ?? 0 })),
    ].sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind));
    const from = query.from ?? null;
    const to = query.to ?? null;
    const net = (e: Entry) => e.debitMinor - e.creditMinor;
    const opening = from ? all.filter((e) => e.date < from).reduce((s, e) => s + net(e), 0) : 0;
    let balance = opening;
    const entries = all.filter((e) => (!from || e.date >= from) && (!to || e.date <= to)).map((e) => ({ ...e, balanceMinor: (balance += net(e)) }));
    return {
      supplierId: supplier.id,
      supplierName: supplier.name,
      gstin: supplier.gstin,
      drugLicenceNumber: supplier.drugLicenceNumber,
      address: [supplier.address, supplier.city, supplier.state, supplier.postalCode].filter(Boolean).join(', ') || null,
      from,
      to,
      openingMinor: opening,
      closingMinor: balance,
      entries,
    };
  },

  // ---- Reorder suggestions --------------------------------------------------------

  async reorderSuggestions(ctx: AuthedContext, query: ReorderSuggestionsQuery) {
    const { rows, total } = await proc.reorderSuggestions(ctx.user.branchId, query);
    return toPage(
      rows.map((r) => {
        const maxLevel = r.max_level ?? r.reorder_level * 2;
        const onOrder = Number(r.on_order);
        return {
          medicineId: r.id,
          code: r.code,
          name: r.name,
          unit: r.unit,
          quantityOnHand: r.quantity_on_hand,
          reorderLevel: r.reorder_level,
          maxLevel,
          onOrder,
          suggestedQuantity: Math.max(1, maxLevel - r.quantity_on_hand - onOrder),
          lastCostMinor: r.last_cost,
          leadTimeDays: r.lead_time_days,
        };
      }),
      total,
      query,
    );
  },
};

async function moveOrder(ctx: AuthedContext, order: Order, from: Parameters<typeof proc.claimOrder>[2], data: Parameters<typeof proc.claimOrder>[3], summary: string) {
  return prisma.$transaction(async (tx) => {
    const ok = await proc.claimOrder(order.id, order.version, from, { ...data, updatedBy: ctx.user.id }, tx);
    if (!ok) throw staleRecord('purchase order');
    await auditService.record(ctx, { action: 'update', entity: 'pharmacy_purchase_order', entityId: order.id, summary }, tx);
    return procurementService.getPurchaseOrder(ctx, order.id, tx);
  });
}

async function activeSupplier(ctx: AuthedContext, supplierId: string): Promise<Supplier> {
  const supplier = await inventoryService.findSupplier(ctx.user.hospitalId, supplierId);
  if (!supplier || !supplier.isActive) throw businessRule('INVALID_SUPPLIER', 'Choose an active supplier from the central store list.');
  return supplier;
}

async function supplierMap(ctx: AuthedContext, ids: string[]) {
  const rows = await Promise.all([...new Set(ids)].map((id) => inventoryService.findSupplier(ctx.user.hospitalId, id)));
  return new Map(rows.filter((s): s is Supplier => Boolean(s)).map((s) => [s.id, s]));
}

// Each medicine once, active.
async function checkedLines(ctx: AuthedContext, lines: CreatePurchaseOrderBody['lines']) {
  const ids = lines.map((l) => l.medicineId);
  if (new Set(ids).size !== ids.length) throw businessRule('INVALID_MEDICINE', 'Each medicine can be on the order once. Change its quantity instead.');
  const medicines = await repo.findMedicinesByIds(ctx.user.branchId, ids);
  if (medicines.length !== ids.length || medicines.some((m) => !m.isActive)) throw businessRule('INVALID_MEDICINE', 'One or more medicines are inactive or could not be found.');
  return lines.map((l) => ({ medicineId: l.medicineId, quantity: l.quantity, expectedRateMinor: l.expectedRateMinor, lineTotalMinor: l.quantity * l.expectedRateMinor }));
}

async function orderDetail(ctx: AuthedContext, order: Order, db: Db) {
  const [supplier, users] = await Promise.all([inventoryService.findSupplier(ctx.user.hospitalId, order.supplierId, db), usersService.names(ctx, [order.createdBy, order.approvedBy])]);
  const nameOf = (id: string | null) => (id ? (users.get(id) ?? null) : null);
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    supplierId: order.supplierId,
    supplierName: supplier?.name ?? 'Supplier',
    status: order.status,
    expectedDate: order.expectedDate ? dayOf(order.expectedDate) : null,
    totalMinor: order.totalMinor,
    lineCount: order.lines.length,
    createdAt: order.createdAt.toISOString(),
    note: order.note,
    supplierGstin: supplier?.gstin ?? null,
    supplierDrugLicenceNumber: supplier?.drugLicenceNumber ?? null,
    createdByName: nameOf(order.createdBy),
    approvedAt: order.approvedAt?.toISOString() ?? null,
    approvedByName: nameOf(order.approvedBy),
    sentAt: order.sentAt?.toISOString() ?? null,
    cancelReason: order.cancelReason,
    version: order.version,
    lines: order.lines.map((l) => ({
      id: l.id,
      medicineId: l.medicineId,
      medicineCode: l.medicine.code,
      medicineName: l.medicine.name,
      unit: l.medicine.unit,
      quantity: l.quantity,
      receivedQuantity: l.receivedQuantity,
      expectedRateMinor: l.expectedRateMinor,
      lineTotalMinor: l.lineTotalMinor,
    })),
  };
}

// Ageing per supplier from the live invoices, payments and credited returns.
async function ageingOf(ctx: AuthedContext, supplierIds: string[], today: string, balances: Awaited<ReturnType<typeof proc.supplierBalances>>) {
  const out = new Map<string, Ageing>();
  if (supplierIds.length === 0) return out;
  const [invoices, payments] = await Promise.all([
    proc.invoicesOf(ctx.user.branchId, supplierIds),
    prisma.pharmacySupplierPayment.findMany({ where: { branchId: ctx.user.branchId, deletedAt: null, supplierId: { in: supplierIds } }, select: { supplierId: true, purchaseId: true, amountMinor: true } }),
  ]);
  for (const supplierId of supplierIds) {
    const specific = new Map<string, number>();
    let general = 0;
    for (const p of payments.filter((x) => x.supplierId === supplierId)) {
      if (p.purchaseId) specific.set(p.purchaseId, (specific.get(p.purchaseId) ?? 0) + p.amountMinor);
      else general += p.amountMinor;
    }
    const open = openInvoices(
      invoices.filter((i) => i.supplierId === supplierId).map((i) => ({ id: i.id, day: dayOf(i.invoiceDate ?? i.receivedAt), totalMinor: i.totalMinor })),
      specific,
      general + (balances.get(supplierId)?.credited ?? 0),
    );
    out.set(supplierId, ageInvoices(open, today));
  }
  return out;
}
