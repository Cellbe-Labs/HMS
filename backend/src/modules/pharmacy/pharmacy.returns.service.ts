import { auditService } from '../../audit/index.ts';
import { businessRule, notFound } from '../../common/errors.ts';
import { assertVersion, staleRecord } from '../../common/optimistic-lock.ts';
import { toPage } from '../../common/pagination.ts';
import { prisma, type Db } from '../../database/client.ts';
import { usersService } from '../auth/index.ts';
import { billingService } from '../billing/index.ts';
import { inventoryService } from '../inventory/index.ts';
import { settingsService } from '../settings/index.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { pharmacyRepository as repo } from './pharmacy.repository.ts';
import { stamp, scope, hospitalToday, addDays, returnedPerLine, SUPPLIER_RETURN_WINDOW_DAYS, recordControlled, dayOf, supplierNames } from './pharmacy.shared.ts';
import type { SupplierReturn } from './pharmacy.shared.ts';
import type { CreateReturnBody, CreateSupplierReturnBody, CreditSupplierReturnBody, ListSupplierReturnsQuery, SendSupplierReturnBody } from './pharmacy.schemas.ts';

export const returnsService = {
  // ---- Returns --------------------------------------------------------------

  // A return is made against a sale: each line can give back at most what was sold on it less what
  // was already returned on it, the refund is that share of the line's total, and only unexpired
  // stock goes back on the shelf. Returns on one sale run one after the other (the sale row is
  // locked first), so two at once cannot both pass the limit. The cashier pays the refund through
  // billing; a ward return on an indent is taken off the admission's running bill instead.
  async createReturn(ctx: AuthedContext, input: CreateReturnBody) {
    const { date: today } = await hospitalToday(ctx);

    return prisma.$transaction(async (tx) => {
      if (!(await repo.lockSale(ctx.user.branchId, input.saleId, tx))) throw notFound('Pharmacy sale');
      const sale = await repo.findSaleById(ctx.user.branchId, input.saleId, tx);
      if (!sale) throw notFound('Pharmacy sale');
      // A cancelled sale already put its stock back; returning it too would count the units twice.
      if (sale.status === 'CANCELLED') throw businessRule('SALE_CANCELLED', 'This sale is cancelled, so nothing can be returned against it.');
      const returned = returnedPerLine(sale.lines, await repo.returnLinesOfSale(sale.id, tx));
      const returnNumber = await settingsService.nextId(ctx, 'pharmacy_return', tx);

      let totalMinor = 0;
      const returnLinesData = [];
      const restock = [];
      const credit = [];
      for (const item of input.items) {
        const lines = sale.lines.filter(
          (l) => l.medicineId === item.medicineId && l.batchId === item.batchId && (!item.saleLineId || l.id === item.saleLineId),
        );
        if (lines.length === 0) throw businessRule('NOT_ON_SALE', 'Only medicines on this sale can be returned against it.');
        const left = lines.reduce((sum, l) => sum + l.quantity - returned.get(l.id)!, 0);
        if (item.quantity > left) {
          throw businessRule('RETURN_OVER_SOLD', `Only ${left} of ${lines[0]!.medicine.name} (batch ${lines[0]!.batch.batchNumber}) can still be returned on this sale.`);
        }
        let quantity = item.quantity;
        for (const line of lines) {
          const take = Math.min(quantity, line.quantity - returned.get(line.id)!);
          if (take <= 0) continue;
          quantity -= take;
          returned.set(line.id, returned.get(line.id)! + take);
          const refundMinor = Math.round((line.totalMinor * take) / line.quantity);
          totalMinor += refundMinor;
          returnLinesData.push({ ...scope(ctx), saleLineId: line.id, medicineId: line.medicineId, batchId: line.batchId, quantity: take, refundMinor });
          credit.push({ code: line.medicine.code, unitPriceMinor: line.unitPriceMinor, quantity: take });
          if (line.batch.expiryDate >= today) restock.push({ line, quantity: take });
          if (quantity === 0) break;
        }
      }

      const ret = await repo.createReturn(
        { ...scope(ctx), ...stamp(ctx), returnNumber, saleId: sale.id, patientId: sale.patientId, totalMinor, reason: input.reason, refundMode: input.refundMode },
        returnLinesData,
        tx,
      );

      for (const { line, quantity } of restock) {
        const balance = (await repo.changeStock(line.medicineId, line.batchId, quantity, tx))!;
        await repo.createMovement(
          {
            ...scope(ctx),
            medicineId: line.medicineId,
            batchId: line.batchId,
            type: 'RETURN',
            quantity,
            balanceAfter: balance,
            referenceId: ret.id,
            referenceNumber: returnNumber,
            note: `Returned: ${input.reason}`,
            createdBy: ctx.user.id,
          },
          tx,
        );
        await recordControlled(
          ctx,
          { id: line.medicineId, schedule: line.medicine.schedule },
          line.batchId,
          { entryType: 'RETURN', quantity, referenceId: ret.id, referenceNumber: returnNumber, patientId: sale.patientId, note: `Returned: ${input.reason}` },
          tx,
        );
      }

      // Medicines given to an admitted patient are not paid yet: while the running bill is a draft
      // they come off it. After the bill is final, the cashier refunds as for any sale.
      const indent = sale.billId ? await repo.findIndentBySaleId(sale.id, tx) : null;
      const onStayBill = !indent && sale.billId ? await billingService.isRunningBill(ctx, sale.billId, tx) : false;
      const credited = indent || onStayBill
        ? await billingService.changeRunningBill(ctx, sale.billId!, { summary: indent ? `Ward return ${returnNumber} on indent ${indent.indentNumber}` : `Return ${returnNumber} on sale ${sale.saleNumber}`, credit }, tx)
        : false;

      await auditService.record(
        ctx,
        {
          action: 'create',
          entity: 'pharmacy_return',
          entityId: ret.id,
          patientId: sale.patientId ?? undefined,
          summary: `Return ${returnNumber} on ${sale.saleNumber} (₹${(totalMinor / 100).toFixed(2)}${credited ? ', taken off the running bill' : ''}${restock.length < returnLinesData.length ? ', expired stock not put back' : ''}): ${input.reason}`,
        },
        tx,
      );

      return {
        id: ret.id,
        returnNumber: ret.returnNumber,
        saleId: ret.saleId,
        patientId: ret.patientId,
        totalMinor: ret.totalMinor,
        reason: ret.reason,
        refundTo: credited ? ('RUNNING_BILL' as const) : ('CASHIER' as const),
        refundMode: credited ? null : ret.refundMode,
        createdAt: ret.createdAt.toISOString(),
        lines: ret.lines.map((l) => ({
          id: l.id,
          medicineId: l.medicineId,
          medicineName: l.medicine.name,
          batchId: l.batchId,
          batchNumber: l.batch.batchNumber,
          quantity: l.quantity,
          refundMinor: l.refundMinor,
        })),
      };
    });
  },


  // ---- Returns to the supplier (wave 4) -----------------------------------------
  // Expired or near-expiry stock (within SUPPLIER_RETURN_WINDOW_DAYS) goes back to the supplier.
  // DRAFT holds the lines at their batch cost; SENT takes the stock (all lines or none); CREDITED
  // records what the supplier gave back, in paise.

  async listSupplierReturns(ctx: AuthedContext, query: ListSupplierReturnsQuery) {
    const { rows, total } = await repo.listSupplierReturns(ctx.user.branchId, query);
    const suppliers = await supplierNames(ctx, rows.map((r) => r.supplierId));
    const data = rows.map((r) => ({
      id: r.id,
      returnNumber: r.returnNumber,
      supplierId: r.supplierId,
      supplierName: suppliers.get(r.supplierId) ?? 'Supplier',
      status: r.status,
      reason: r.reason,
      totalMinor: r.totalMinor,
      creditAmountMinor: r.creditAmountMinor,
      lineCount: r._count.lines,
      createdAt: r.createdAt.toISOString(),
      sentAt: r.sentAt?.toISOString() ?? null,
      creditedAt: r.creditedAt?.toISOString() ?? null,
    }));
    return toPage(data, total, query);
  },

  async getSupplierReturn(ctx: AuthedContext, id: string, db: Db = prisma) {
    const ret = await repo.findSupplierReturnById(ctx.user.branchId, id, db);
    if (!ret) throw notFound('Supplier return');
    return this.supplierReturnDetail(ctx, ret, db);
  },

  async supplierReturnDetail(ctx: AuthedContext, ret: SupplierReturn, db: Db = prisma) {
    const [suppliers, names] = await Promise.all([supplierNames(ctx, [ret.supplierId], db), usersService.names(ctx, [ret.createdBy, ret.sentBy, ret.creditedBy])]);
    const nameOf = (userId: string | null) => (userId ? (names.get(userId) ?? null) : null);
    return {
      id: ret.id,
      returnNumber: ret.returnNumber,
      supplierId: ret.supplierId,
      supplierName: suppliers.get(ret.supplierId) ?? 'Supplier',
      status: ret.status,
      reason: ret.reason,
      note: ret.note,
      totalMinor: ret.totalMinor,
      creditAmountMinor: ret.creditAmountMinor,
      creditNoteNumber: ret.creditNoteNumber,
      purchaseId: ret.purchaseId,
      purchaseNumber: ret.purchaseId ? ((await db.pharmacyPurchase.findUnique({ where: { id: ret.purchaseId }, select: { purchaseNumber: true } }))?.purchaseNumber ?? null) : null,
      debitNoteNumber: ret.debitNoteNumber,
      lineCount: ret.lines.length,
      createdAt: ret.createdAt.toISOString(),
      createdByName: nameOf(ret.createdBy),
      sentAt: ret.sentAt?.toISOString() ?? null,
      sentByName: nameOf(ret.sentBy),
      creditedAt: ret.creditedAt?.toISOString() ?? null,
      creditedByName: nameOf(ret.creditedBy),
      version: ret.version,
      lines: ret.lines.map((l) => ({
        id: l.id,
        medicineId: l.medicineId,
        medicineCode: l.medicine.code,
        medicineName: l.medicine.name,
        batchId: l.batchId,
        batchNumber: l.batch.batchNumber,
        expiryDate: dayOf(l.batch.expiryDate),
        quantity: l.quantity,
        unitCostMinor: l.unitCostMinor,
        lineTotalMinor: l.lineTotalMinor,
      })),
    };
  },

  async createSupplierReturn(ctx: AuthedContext, input: CreateSupplierReturnBody) {
    const supplier = await inventoryService.findSupplier(ctx.user.hospitalId, input.supplierId);
    if (!supplier || !supplier.isActive) throw businessRule('INVALID_SUPPLIER', 'Choose an active supplier from the central store list.');
    const { date: today } = await hospitalToday(ctx);
    const windowEnd = addDays(today, SUPPLIER_RETURN_WINDOW_DAYS);
    // Against a GRN: it must be this supplier's, and every batch comes from it. Any batch of it may go back.
    let purchase: { id: string; purchaseNumber: string; batchIds: Set<string> } | null = null;
    if (input.purchaseId) {
      const grn = await repo.findPurchaseById(ctx.user.branchId, input.purchaseId);
      if (!grn || grn.supplierId !== supplier.id || grn.status === 'REVERSED') throw businessRule('INVALID_PURCHASE', 'Choose a goods received note of this supplier that has not been reversed.');
      const batches = await prisma.pharmacyBatch.findMany({ where: { purchaseId: grn.id }, select: { id: true } });
      purchase = { id: grn.id, purchaseNumber: grn.purchaseNumber, batchIds: new Set(batches.map((b) => b.id)) };
    }

    const lines: { hospitalId: string; branchId: string; medicineId: string; batchId: string; quantity: number; unitCostMinor: number; lineTotalMinor: number }[] = [];
    for (const item of input.lines) {
      const batch = await repo.findBatchById(ctx.user.branchId, item.batchId);
      if (!batch) throw businessRule('INVALID_BATCH', 'One of the batches could not be found.');
      if (purchase && !purchase.batchIds.has(batch.id)) {
        throw businessRule('BATCH_NOT_IN_PURCHASE', `Batch ${batch.batchNumber} of ${batch.medicine.name} did not come in on ${purchase.purchaseNumber}.`);
      }
      if (!purchase && batch.expiryDate > windowEnd) {
        throw businessRule(
          'NOT_NEAR_EXPIRY',
          `Batch ${batch.batchNumber} of ${batch.medicine.name} expires on ${dayOf(batch.expiryDate)}. Only expired stock, or stock expiring within ${SUPPLIER_RETURN_WINDOW_DAYS} days, goes back to the supplier.`,
        );
      }
      if (item.quantity > batch.quantity) {
        throw businessRule('INSUFFICIENT_STOCK', `Batch ${batch.batchNumber} of ${batch.medicine.name} has ${batch.quantity} left, ${item.quantity} asked for.`);
      }
      lines.push({ ...scope(ctx), medicineId: batch.medicineId, batchId: batch.id, quantity: item.quantity, unitCostMinor: batch.unitCostMinor, lineTotalMinor: item.quantity * batch.unitCostMinor });
    }
    const totalMinor = lines.reduce((sum, l) => sum + l.lineTotalMinor, 0);

    return prisma.$transaction(async (tx) => {
      const returnNumber = await settingsService.nextId(ctx, 'pharmacy_supplier_return', tx);
      const ret = await repo.createSupplierReturn(
        { ...scope(ctx), ...stamp(ctx), returnNumber, supplierId: supplier.id, purchaseId: purchase?.id ?? null, status: 'DRAFT', reason: input.reason, note: input.note, totalMinor },
        lines,
        tx,
      );
      await auditService.record(
        ctx,
        { action: 'create', entity: 'pharmacy_supplier_return', entityId: ret.id, summary: `Return to supplier ${returnNumber} for ${supplier.name} drafted (${lines.length} batches, ₹${(totalMinor / 100).toFixed(2)} at cost)` },
        tx,
      );
      return this.supplierReturnDetail(ctx, (await repo.findSupplierReturnById(ctx.user.branchId, ret.id, tx))!, tx);
    });
  },

  // The stock leaves: each line comes off its batch with a conditional update, so a batch sold
  // since the draft stops the whole return.
  async sendSupplierReturn(ctx: AuthedContext, id: string, input: SendSupplierReturnBody) {
    const ret = await repo.findSupplierReturnById(ctx.user.branchId, id);
    if (!ret) throw notFound('Supplier return');
    if (ret.status !== 'DRAFT') throw businessRule('RETURN_NOT_DRAFT', `Return ${ret.returnNumber} has already been sent.`);
    assertVersion('supplier return', ret, input.version);

    return prisma.$transaction(async (tx) => {
      const claimed = await repo.claimSupplierReturn(id, input.version, 'DRAFT', { status: 'SENT', sentAt: new Date(), sentBy: ctx.user.id, debitNoteNumber: await settingsService.nextId(ctx, 'pharmacy_debit_note', tx), updatedBy: ctx.user.id }, tx);
      if (!claimed) throw staleRecord('supplier return');
      for (const line of ret.lines) {
        const balance = await repo.changeStock(line.medicineId, line.batchId, -line.quantity, tx);
        if (balance === null) {
          throw businessRule('INSUFFICIENT_STOCK', `Not enough ${line.medicine.name} left in batch ${line.batch.batchNumber} to send ${line.quantity}. Make a new return with what is left.`);
        }
        const note = `Returned to supplier: ${ret.reason}`;
        await repo.createMovement(
          { ...scope(ctx), medicineId: line.medicineId, batchId: line.batchId, type: 'SUPPLIER_RETURN', quantity: -line.quantity, balanceAfter: balance, referenceId: ret.id, referenceNumber: ret.returnNumber, note, createdBy: ctx.user.id },
          tx,
        );
        await recordControlled(ctx, { id: line.medicineId, schedule: line.medicine.schedule }, line.batchId, { entryType: 'SUPPLIER_RETURN', quantity: -line.quantity, referenceId: ret.id, referenceNumber: ret.returnNumber, note }, tx);
      }
      await auditService.record(
        ctx,
        { action: 'update', entity: 'pharmacy_supplier_return', entityId: ret.id, summary: `Sent return ${ret.returnNumber} to the supplier; stock taken (₹${(ret.totalMinor / 100).toFixed(2)} at cost)` },
        tx,
      );
      return this.supplierReturnDetail(ctx, (await repo.findSupplierReturnById(ctx.user.branchId, id, tx))!, tx);
    });
  },

  async creditSupplierReturn(ctx: AuthedContext, id: string, input: CreditSupplierReturnBody) {
    const ret = await repo.findSupplierReturnById(ctx.user.branchId, id);
    if (!ret) throw notFound('Supplier return');
    if (ret.status !== 'SENT') {
      throw businessRule('RETURN_NOT_SENT', ret.status === 'DRAFT' ? `Send return ${ret.returnNumber} before recording the credit.` : `Return ${ret.returnNumber} is already credited.`);
    }
    assertVersion('supplier return', ret, input.version);
    if (input.creditAmountMinor > ret.totalMinor) {
      throw businessRule('CREDIT_OVER_VALUE', `The credit cannot be more than the return's value at cost, ₹${(ret.totalMinor / 100).toFixed(2)}.`);
    }

    return prisma.$transaction(async (tx) => {
      const claimed = await repo.claimSupplierReturn(
        id,
        input.version,
        'SENT',
        { status: 'CREDITED', creditAmountMinor: input.creditAmountMinor, creditNoteNumber: input.creditNoteNumber, creditedAt: new Date(), creditedBy: ctx.user.id, updatedBy: ctx.user.id },
        tx,
      );
      if (!claimed) throw staleRecord('supplier return');
      await auditService.record(
        ctx,
        {
          action: 'update',
          entity: 'pharmacy_supplier_return',
          entityId: ret.id,
          summary: `Supplier credit on return ${ret.returnNumber}: ₹${(input.creditAmountMinor / 100).toFixed(2)} of ₹${(ret.totalMinor / 100).toFixed(2)}${input.creditNoteNumber ? ` (credit note ${input.creditNoteNumber})` : ''}`,
        },
        tx,
      );
      return this.supplierReturnDetail(ctx, (await repo.findSupplierReturnById(ctx.user.branchId, id, tx))!, tx);
    });
  },

};
