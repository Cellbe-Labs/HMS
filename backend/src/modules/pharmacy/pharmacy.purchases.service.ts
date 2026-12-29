import { auditService } from '../../audit/index.ts';
import { businessRule, notFound } from '../../common/errors.ts';
import { toPage } from '../../common/pagination.ts';
import { prisma, type Db } from '../../database/client.ts';
import { inventoryService } from '../inventory/index.ts';
import { settingsService } from '../settings/index.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { pharmacyRepository as repo } from './pharmacy.repository.ts';
import { stamp, scope, recordControlled } from './pharmacy.shared.ts';

import type { CreatePurchaseBody, ListPurchasesQuery } from './pharmacy.schemas.ts';

export const purchasesService = {
  // ---- Purchases (GRN) ------------------------------------------------------

  async listPurchases(ctx: AuthedContext, query: ListPurchasesQuery) {
    const { rows, total } = await repo.listPurchases(ctx.user.branchId, query);
    const supplierIds = [...new Set(rows.map((r) => r.supplierId))];
    const suppliers = await Promise.all(
      supplierIds.map((id) => inventoryService.findSupplier(ctx.user.hospitalId, id)),
    );
    const supplierMap = new Map(suppliers.filter((s): s is NonNullable<typeof s> => Boolean(s)).map((s) => [s.id, s]));

    const data = rows.map((r) => ({
      id: r.id,
      purchaseNumber: r.purchaseNumber,
      supplierId: r.supplierId,
      supplierName: supplierMap.get(r.supplierId)?.name ?? 'Supplier',
      supplierDrugLicenceNumber: supplierMap.get(r.supplierId)?.drugLicenceNumber ?? null,
      supplierInvoiceNumber: r.supplierInvoiceNumber,
      invoiceDate: r.invoiceDate ? r.invoiceDate.toISOString().slice(0, 10) : null,
      receivedAt: r.receivedAt.toISOString(),
      totalMinor: r.totalMinor,
      lineCount: r._count.lines,
    }));

    return toPage(data, total, query);
  },

  async getPurchase(ctx: AuthedContext, id: string, db: Db = prisma) {
    const purchase = await repo.findPurchaseById(ctx.user.branchId, id, db);
    if (!purchase) throw notFound('Pharmacy purchase');

    const supplier = await inventoryService.findSupplier(ctx.user.hospitalId, purchase.supplierId, db);

    return {
      id: purchase.id,
      purchaseNumber: purchase.purchaseNumber,
      supplierId: purchase.supplierId,
      supplierName: supplier?.name ?? 'Supplier',
      supplierDrugLicenceNumber: supplier?.drugLicenceNumber ?? null,
      supplierInvoiceNumber: purchase.supplierInvoiceNumber,
      invoiceDate: purchase.invoiceDate ? purchase.invoiceDate.toISOString().slice(0, 10) : null,
      receivedAt: purchase.receivedAt.toISOString(),
      totalMinor: purchase.totalMinor,
      note: purchase.note,
      lineCount: purchase.lines.length,
      lines: purchase.lines.map((l) => ({
        id: l.id,
        medicineId: l.medicineId,
        medicineName: l.medicine.name,
        batchNumber: l.batchNumber,
        expiryDate: l.expiryDate.toISOString().slice(0, 10),
        quantity: l.quantity,
        unitCostMinor: l.unitCostMinor,
        mrpMinor: l.mrpMinor,
        lineTotalMinor: l.lineTotalMinor,
      })),
    };
  },

  async createPurchase(ctx: AuthedContext, input: CreatePurchaseBody) {
    const supplier = await inventoryService.findSupplier(ctx.user.hospitalId, input.supplierId);
    if (!supplier || !supplier.isActive) {
      throw businessRule('INVALID_SUPPLIER', 'Choose an active supplier from the central store list.');
    }

    const medicineIds = [...new Set(input.lines.map((l) => l.medicineId))];
    const medicines = await repo.findMedicinesByIds(ctx.user.branchId, medicineIds);
    if (medicines.length !== medicineIds.length) {
      throw businessRule('INVALID_MEDICINE', 'One or more selected medicines could not be found.');
    }

    return prisma.$transaction(async (tx) => {
      const purchaseNumber = await settingsService.nextId(ctx, 'pharmacy_purchase', tx);
      const totalMinor = input.lines.reduce((sum, l) => sum + l.quantity * l.unitCostMinor, 0);

      const purchase = await repo.createPurchase(
        {
          ...scope(ctx),
          ...stamp(ctx),
          purchaseNumber,
          supplierId: input.supplierId,
          supplierInvoiceNumber: input.supplierInvoiceNumber,
          invoiceDate: input.invoiceDate ? new Date(`${input.invoiceDate}T00:00:00.000Z`) : null,
          totalMinor,
          note: input.note,
        },
        input.lines.map((l) => ({
          hospitalId: ctx.user.hospitalId,
          branchId: ctx.user.branchId,
          medicineId: l.medicineId,
          batchNumber: l.batchNumber,
          expiryDate: new Date(`${l.expiryDate}T00:00:00.000Z`),
          quantity: l.quantity,
          unitCostMinor: l.unitCostMinor,
          mrpMinor: l.mrpMinor,
          lineTotalMinor: l.quantity * l.unitCostMinor,
        })),
        tx,
      );

      // Create or increment batch, increment medicine stock, record movement
      for (const line of purchase.lines) {
        const batch = await repo.createBatch(
          {
            ...scope(ctx),
            ...stamp(ctx),
            medicineId: line.medicineId,
            batchNumber: line.batchNumber,
            expiryDate: line.expiryDate,
            quantity: line.quantity,
            unitCostMinor: line.unitCostMinor,
            mrpMinor: line.mrpMinor,
            purchaseId: purchase.id,
          },
          tx,
        );

        // The batch was just created with its quantity, so only the medicine's total goes up.
        const newStock = (await repo.changeStock(line.medicineId, null, line.quantity, tx))!;

        await repo.createMovement(
          {
            ...scope(ctx),
            medicineId: line.medicineId,
            batchId: batch.id,
            type: 'RECEIPT',
            quantity: line.quantity,
            balanceAfter: newStock,
            referenceId: purchase.id,
            referenceNumber: purchaseNumber,
            note: `GRN from ${supplier.name}`,
            createdBy: ctx.user.id,
          },
          tx,
        );
        const medicine = medicines.find((m) => m.id === line.medicineId)!;
        await recordControlled(ctx, medicine, batch.id, { entryType: 'PURCHASE', quantity: line.quantity, referenceId: purchase.id, referenceNumber: purchaseNumber, note: `GRN from ${supplier.name}` }, tx);
      }

      await auditService.record(
        ctx,
        {
          action: 'create',
          entity: 'pharmacy_purchase',
          entityId: purchase.id,
          summary: `Received pharmacy GRN ${purchaseNumber} from ${supplier.name} (${purchase.lines.length} lines, ₹${(totalMinor / 100).toFixed(2)})`,
        },
        tx,
      );

      // Read inside the transaction: the purchase is not committed yet.
      return this.getPurchase(ctx, purchase.id, tx);
    });
  },

};
