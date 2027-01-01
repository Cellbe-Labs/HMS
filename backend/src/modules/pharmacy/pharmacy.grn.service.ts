// Goods received notes, step 4: per-line tax, discount and free units (scheme), freight, a check
// against the supplier's invoice total, a link to a purchase order, and reversal while the stock
// is untouched. These replace the plain versions in pharmacy.purchases.service.ts (spread later).
import { auditService } from '../../audit/index.ts';
import { businessRule, notFound } from '../../common/errors.ts';
import { assertVersion, staleRecord } from '../../common/optimistic-lock.ts';
import { toPage } from '../../common/pagination.ts';
import { prisma, type Db } from '../../database/client.ts';
import { inventoryService } from '../inventory/index.ts';
import { settingsService } from '../settings/index.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { pharmacyRepository as repo } from './pharmacy.repository.ts';
import { procurementRepository as proc } from './pharmacy.procurement.repository.ts';
import { stamp, scope, recordControlled, dayOf, hospitalToday } from './pharmacy.shared.ts';
import { assertStoreChoice } from './pharmacy.stores.ts';
import type { CreatePurchaseBody, ListPurchasesQuery } from './pharmacy.schemas.ts';
import type { ReversePurchaseBody, UpdatePurchaseBody } from './pharmacy.procurement.schemas.ts';

// An invoice total within this of the computed one is rounding, not a mismatch (paise).
export const INVOICE_TOLERANCE_MINOR = 100;

// One GRN line: discount comes off the paid amount, tax is on what is left, and the free units
// join the same batch, so the batch cost per unit is the net spread over paid plus free units.
export function priceLine(line: { quantity: number; freeQuantity: number; unitCostMinor: number; discountMinor: number; taxPercent: number }) {
  const gross = line.quantity * line.unitCostMinor;
  const discountMinor = Math.min(line.discountMinor, gross);
  const net = gross - discountMinor;
  const taxMinor = Math.round((net * line.taxPercent) / 100);
  const units = line.quantity + line.freeQuantity;
  return { discountMinor, taxMinor, lineTotalMinor: net + taxMinor, stockQuantity: units, batchCostMinor: Math.round(net / units) };
}

const orderStatusAfterReceipt = (lines: { quantity: number; receivedQuantity: number }[]) =>
  lines.every((l) => l.receivedQuantity >= l.quantity) ? 'CLOSED' : lines.some((l) => l.receivedQuantity > 0) ? 'PARTLY_RECEIVED' : null;

export const grnService = {
  async listPurchases(ctx: AuthedContext, query: ListPurchasesQuery) {
    const { rows, total } = await repo.listPurchases(ctx.user.branchId, query);
    const suppliers = await supplierMap(ctx, rows.map((r) => r.supplierId));
    return toPage(
      rows.map((r) => ({
        id: r.id,
        purchaseNumber: r.purchaseNumber,
        supplierId: r.supplierId,
        supplierName: suppliers.get(r.supplierId)?.name ?? 'Supplier',
        supplierDrugLicenceNumber: suppliers.get(r.supplierId)?.drugLicenceNumber ?? null,
        supplierInvoiceNumber: r.supplierInvoiceNumber,
        invoiceDate: r.invoiceDate ? dayOf(r.invoiceDate) : null,
        receivedAt: r.receivedAt.toISOString(),
        totalMinor: r.totalMinor,
        invoiceTotalMinor: r.invoiceTotalMinor,
        status: r.status,
        lineCount: r._count.lines,
      })),
      total,
      query,
    );
  },

  async getPurchase(ctx: AuthedContext, id: string, db: Db = prisma) {
    const p = await repo.findPurchaseById(ctx.user.branchId, id, db);
    if (!p) throw notFound('Pharmacy purchase');
    const [supplier, order] = await Promise.all([
      inventoryService.findSupplier(ctx.user.hospitalId, p.supplierId, db),
      p.purchaseOrderId ? db.pharmacyPurchaseOrder.findUnique({ where: { id: p.purchaseOrderId }, select: { orderNumber: true } }) : null,
    ]);
    // The batch each line created, matched by medicine and batch number (the same way a reversal finds them), so a screen can link to its label.
    const batches = await proc.batchesOfPurchase(p.id, db);
    const taken = new Set<string>();
    const batchIdOf = (l: { medicineId: string; batchNumber: string }) => {
      const b = batches.find((x) => !taken.has(x.id) && x.medicineId === l.medicineId && x.batchNumber === l.batchNumber);
      if (b) taken.add(b.id);
      return b?.id ?? null;
    };
    const taxMinor = p.taxMinor;
    const discountMinor = p.lines.reduce((s, l) => s + l.discountMinor, 0);
    return {
      id: p.id,
      purchaseNumber: p.purchaseNumber,
      supplierId: p.supplierId,
      supplierName: supplier?.name ?? 'Supplier',
      supplierDrugLicenceNumber: supplier?.drugLicenceNumber ?? null,
      supplierInvoiceNumber: p.supplierInvoiceNumber,
      invoiceDate: p.invoiceDate ? dayOf(p.invoiceDate) : null,
      receivedAt: p.receivedAt.toISOString(),
      totalMinor: p.totalMinor,
      invoiceTotalMinor: p.invoiceTotalMinor,
      status: p.status,
      lineCount: p.lines.length,
      note: p.note,
      freightMinor: p.freightMinor,
      taxMinor,
      discountMinor,
      mismatchMinor: p.invoiceTotalMinor === null ? null : p.invoiceTotalMinor - p.totalMinor,
      purchaseOrderId: p.purchaseOrderId,
      purchaseOrderNumber: order?.orderNumber ?? null,
      reversedAt: p.reversedAt?.toISOString() ?? null,
      reverseReason: p.reverseReason,
      version: p.version,
      lines: p.lines.map((l) => ({
        id: l.id,
        medicineId: l.medicineId,
        medicineName: l.medicine.name,
        batchNumber: l.batchNumber,
        batchId: batchIdOf(l),
        expiryDate: dayOf(l.expiryDate),
        quantity: l.quantity,
        freeQuantity: l.freeQuantity,
        unitCostMinor: l.unitCostMinor,
        mrpMinor: l.mrpMinor,
        discountMinor: l.discountMinor,
        taxPercent: l.taxPercent,
        taxMinor: l.taxMinor,
        lineTotalMinor: l.lineTotalMinor,
      })),
    };
  },

  async createPurchase(ctx: AuthedContext, input: CreatePurchaseBody) {
    const supplier = await inventoryService.findSupplier(ctx.user.hospitalId, input.supplierId);
    if (!supplier || !supplier.isActive) throw businessRule('INVALID_SUPPLIER', 'Choose an active supplier from the central store list.');

    const medicineIds = [...new Set(input.lines.map((l) => l.medicineId))];
    const medicines = await repo.findMedicinesByIds(ctx.user.branchId, medicineIds);
    if (medicines.length !== medicineIds.length) throw businessRule('INVALID_MEDICINE', 'One or more selected medicines could not be found.');
    // Received into the chosen store; left out, the main store (a batch with no store).
    const storeId = (await assertStoreChoice(ctx, input.storeId ?? undefined)) ?? null;

    // Stock that is already out of date is never received onto the shelf.
    const { day: todayDay } = await hospitalToday(ctx);
    const expired = input.lines.find((l) => l.expiryDate < todayDay);
    if (expired) {
      const name = medicines.find((m) => m.id === expired.medicineId)?.name ?? 'A medicine';
      throw businessRule('EXPIRED_ON_RECEIPT', `Batch ${expired.batchNumber} of ${name} expired on ${expired.expiryDate}. Expired stock cannot be received; send it back to the supplier.`);
    }

    const priced = input.lines.map((l) => ({ line: l, ...priceLine(l) }));
    const freightMinor = input.freightMinor ?? 0;
    const totalMinor = priced.reduce((s, p) => s + p.lineTotalMinor, 0) + freightMinor;
    if (input.invoiceTotalMinor != null && Math.abs(input.invoiceTotalMinor - totalMinor) > INVOICE_TOLERANCE_MINOR && !input.acceptMismatch) {
      throw businessRule(
        'INVOICE_MISMATCH',
        `The lines come to ₹${(totalMinor / 100).toFixed(2)} but the invoice total is ₹${(input.invoiceTotalMinor / 100).toFixed(2)}. Check the rates, tax and freight, or accept the difference.`,
        { computedMinor: totalMinor, invoiceTotalMinor: input.invoiceTotalMinor },
      );
    }

    return prisma.$transaction(async (tx) => {
      let order: Awaited<ReturnType<typeof proc.findOrderById>> = null;
      if (input.purchaseOrderId) {
        order = await proc.findOrderById(ctx.user.branchId, input.purchaseOrderId, tx);
        if (!order || order.supplierId !== input.supplierId) throw businessRule('INVALID_ORDER', 'Choose a purchase order of this supplier.');
        if (!['APPROVED', 'SENT', 'PARTLY_RECEIVED'].includes(order.status)) {
          throw businessRule('ORDER_NOT_OPEN', `Order ${order.orderNumber} is ${order.status.toLowerCase().replace('_', ' ')} and cannot be received against.`);
        }
        const onOrder = new Set(order.lines.map((l) => l.medicineId));
        const stray = input.lines.find((l) => !onOrder.has(l.medicineId));
        if (stray) throw businessRule('NOT_ON_ORDER', `A medicine received is not on order ${order.orderNumber}. Receive it without the order link, or add it to the order first.`);
      }

      const purchaseNumber = await settingsService.nextId(ctx, 'pharmacy_purchase', tx);
      const purchase = await repo.createPurchase(
        {
          ...scope(ctx),
          ...stamp(ctx),
          purchaseNumber,
          supplierId: input.supplierId,
          supplierInvoiceNumber: input.supplierInvoiceNumber,
          invoiceDate: input.invoiceDate ? new Date(`${input.invoiceDate}T00:00:00.000Z`) : null,
          totalMinor,
          freightMinor,
          taxMinor: priced.reduce((s, p) => s + p.taxMinor, 0),
          invoiceTotalMinor: input.invoiceTotalMinor ?? null,
          purchaseOrderId: order?.id ?? null,
          note: input.note,
        },
        priced.map(({ line: l, discountMinor, taxMinor, lineTotalMinor }) => ({
          hospitalId: ctx.user.hospitalId,
          branchId: ctx.user.branchId,
          medicineId: l.medicineId,
          batchNumber: l.batchNumber,
          expiryDate: new Date(`${l.expiryDate}T00:00:00.000Z`),
          quantity: l.quantity,
          freeQuantity: l.freeQuantity ?? 0,
          unitCostMinor: l.unitCostMinor,
          mrpMinor: l.mrpMinor,
          discountMinor,
          taxPercent: l.taxPercent ?? 0,
          taxMinor,
          lineTotalMinor,
        })),
        tx,
      );

      const used = new Set<string>();
      for (let i = 0; i < purchase.lines.length; i++) {
        const line = purchase.lines.find((l) => l.batchNumber === priced[i]!.line.batchNumber && l.medicineId === priced[i]!.line.medicineId && !used.has(l.id))!;
        used.add(line.id);
        const { stockQuantity, batchCostMinor } = priced[i]!;
        const batch = await repo.createBatch(
          { ...scope(ctx), ...stamp(ctx), medicineId: line.medicineId, batchNumber: line.batchNumber, expiryDate: line.expiryDate, quantity: stockQuantity, unitCostMinor: batchCostMinor, mrpMinor: line.mrpMinor, purchaseId: purchase.id, storeId },
          tx,
        );
        const newStock = (await repo.changeStock(line.medicineId, null, stockQuantity, tx))!;
        const note = `GRN from ${supplier.name}${line.freeQuantity ? ` (${line.freeQuantity} free)` : ''}`;
        await repo.createMovement(
          { ...scope(ctx), medicineId: line.medicineId, batchId: batch.id, type: 'RECEIPT', quantity: stockQuantity, balanceAfter: newStock, referenceId: purchase.id, referenceNumber: purchaseNumber, note, createdBy: ctx.user.id },
          tx,
        );
        const medicine = medicines.find((m) => m.id === line.medicineId)!;
        await recordControlled(ctx, medicine, batch.id, { entryType: 'PURCHASE', quantity: stockQuantity, referenceId: purchase.id, referenceNumber: purchaseNumber, note }, tx);
        if (order) await proc.receiveOnOrder(order.id, line.medicineId, line.quantity, tx);
      }

      if (order) await syncOrderStatus(order.id, tx, ctx);

      await auditService.record(
        ctx,
        { action: 'create', entity: 'pharmacy_purchase', entityId: purchase.id, summary: `Received pharmacy GRN ${purchaseNumber} from ${supplier.name} (${purchase.lines.length} lines, ₹${(totalMinor / 100).toFixed(2)})${order ? ` against ${order.orderNumber}` : ''}` },
        tx,
      );
      return this.getPurchase(ctx, purchase.id, tx);
    });
  },

  // The header only: invoice number, date, total and note. Stock and lines change by reversing
  // the GRN and receiving it again.
  async updatePurchase(ctx: AuthedContext, id: string, input: UpdatePurchaseBody) {
    const before = await repo.findPurchaseById(ctx.user.branchId, id);
    if (!before) throw notFound('Pharmacy purchase');
    if (before.status === 'REVERSED') throw businessRule('PURCHASE_REVERSED', `${before.purchaseNumber} has been reversed and cannot change.`);
    assertVersion('purchase', before, input.version);
    const { version, invoiceDate, ...rest } = input;
    return prisma.$transaction(async (tx) => {
      const ok = await proc.claimPurchase(
        id,
        version,
        { ...rest, ...(invoiceDate !== undefined ? { invoiceDate: invoiceDate ? new Date(`${invoiceDate}T00:00:00.000Z`) : null } : {}), updatedBy: ctx.user.id },
        tx,
      );
      if (!ok) throw staleRecord('purchase');
      await auditService.record(ctx, { action: 'update', entity: 'pharmacy_purchase', entityId: id, summary: `Corrected the invoice details of GRN ${before.purchaseNumber}` }, tx);
      return this.getPurchase(ctx, id, tx);
    });
  },

  // Opposite stock movements, only while every batch of the GRN is exactly as received and no
  // return to the supplier is open against it.
  async reversePurchase(ctx: AuthedContext, id: string, input: ReversePurchaseBody) {
    const purchase = await repo.findPurchaseById(ctx.user.branchId, id);
    if (!purchase) throw notFound('Pharmacy purchase');
    if (purchase.status === 'REVERSED') throw businessRule('PURCHASE_REVERSED', `${purchase.purchaseNumber} is already reversed.`);
    assertVersion('purchase', purchase, input.version);

    return prisma.$transaction(async (tx) => {
      if ((await proc.openReturnsOfPurchase(id, tx)) > 0) throw businessRule('HAS_RETURNS', `A return to the supplier was made against ${purchase.purchaseNumber}. Reverse it only after removing that return.`);
      if ((await proc.paymentsOfPurchase(id, tx)) > 0) throw businessRule('HAS_PAYMENTS', `A payment was recorded against ${purchase.purchaseNumber}. It cannot be reversed.`);
      const batches = await proc.batchesOfPurchase(id, tx);
      const taken = new Set<string>();
      const pairs = purchase.lines.map((line) => {
        const batch = batches.find((b) => !taken.has(b.id) && b.medicineId === line.medicineId && b.batchNumber === line.batchNumber);
        if (batch) taken.add(batch.id);
        return { line, batch };
      });
      for (const { line, batch } of pairs) {
        const units = line.quantity + line.freeQuantity;
        if (!batch || batch.quantity !== units) {
          throw businessRule('STOCK_USED', `Batch ${line.batchNumber} of ${line.medicine.name} has been partly sold or moved, so ${purchase.purchaseNumber} cannot be reversed. Return the rest to the supplier instead.`);
        }
      }
      const ok = await proc.claimPurchase(id, input.version, { status: 'REVERSED', reversedAt: new Date(), reversedBy: ctx.user.id, reverseReason: input.reason, updatedBy: ctx.user.id }, tx);
      if (!ok) throw staleRecord('purchase');
      const medicines = await repo.findMedicinesByIds(ctx.user.branchId, [...new Set(purchase.lines.map((l) => l.medicineId))], tx);
      for (const { line, batch } of pairs) {
        const units = line.quantity + line.freeQuantity;
        const balance = await repo.changeStock(line.medicineId, batch!.id, -units, tx);
        if (balance === null) throw businessRule('STOCK_USED', `Batch ${line.batchNumber} of ${line.medicine.name} was sold while reversing. Try again.`);
        const note = `GRN ${purchase.purchaseNumber} reversed: ${input.reason}`;
        await repo.createMovement(
          { ...scope(ctx), medicineId: line.medicineId, batchId: batch!.id, type: 'ADJUSTMENT', quantity: -units, balanceAfter: balance, referenceId: purchase.id, referenceNumber: purchase.purchaseNumber, note, createdBy: ctx.user.id },
          tx,
        );
        const medicine = medicines.find((m) => m.id === line.medicineId)!;
        await recordControlled(ctx, medicine, batch!.id, { entryType: 'ADJUSTMENT', quantity: -units, referenceId: purchase.id, referenceNumber: purchase.purchaseNumber, note }, tx);
        if (purchase.purchaseOrderId) await proc.receiveOnOrder(purchase.purchaseOrderId, line.medicineId, -line.quantity, tx);
      }
      if (purchase.purchaseOrderId) await syncOrderStatus(purchase.purchaseOrderId, tx, ctx);
      await auditService.record(ctx, { action: 'update', entity: 'pharmacy_purchase', entityId: id, summary: `Reversed GRN ${purchase.purchaseNumber}: ${input.reason}` }, tx);
      return this.getPurchase(ctx, id, tx);
    });
  },
};

// After stock arrives or is reversed: close the order when everything came, otherwise partly
// received, or back to sent (approved when it never went) when nothing is left received.
export async function syncOrderStatus(orderId: string, tx: Db, ctx: AuthedContext) {
  const [order, totals] = await Promise.all([tx.pharmacyPurchaseOrder.findUnique({ where: { id: orderId } }), proc.orderLineTotals(orderId, tx)]);
  if (!order) return;
  const next = orderStatusAfterReceipt(totals) ?? (order.sentAt ? 'SENT' : 'APPROVED');
  if (next !== order.status) await tx.pharmacyPurchaseOrder.update({ where: { id: orderId }, data: { status: next, updatedBy: ctx.user.id, version: { increment: 1 } } });
}

async function supplierMap(ctx: AuthedContext, ids: string[]) {
  const unique = [...new Set(ids)];
  const rows = await Promise.all(unique.map((id) => inventoryService.findSupplier(ctx.user.hospitalId, id)));
  return new Map(rows.filter((s): s is NonNullable<typeof s> => Boolean(s)).map((s) => [s.id, s]));
}
