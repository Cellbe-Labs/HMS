import { auditService } from '../../audit/index.ts';
import { businessRule, notFound } from '../../common/errors.ts';
import { publish } from '../../common/events.ts';
import { prisma } from '../../database/client.ts';
import { settingsService } from '../settings/index.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { pharmacyRepository as repo } from './pharmacy.repository.ts';
import { stamp, scope, recordControlled, assertWitness } from './pharmacy.shared.ts';
import type { Schedule } from './pharmacy.shared.ts';
import type { CreateAdjustmentBody } from './pharmacy.schemas.ts';

export const adjustmentsService = {
  // ---- Adjustments ----------------------------------------------------------

  async createAdjustment(ctx: AuthedContext, input: CreateAdjustmentBody) {
    const medicine = await repo.findMedicineById(ctx.user.branchId, input.medicineId);
    if (!medicine) throw notFound('Medicine');

    let batch = null;
    if (input.batchId) {
      batch = await repo.findBatchById(ctx.user.branchId, input.batchId);
      if (!batch || batch.medicineId !== medicine.id) {
        throw businessRule('INVALID_BATCH', 'The specified batch does not belong to this medicine.');
      }
    }

    // The register keeps a balance per batch, so a controlled drug is adjusted batch by batch.
    if (medicine.schedule && !batch) {
      throw businessRule('BATCH_REQUIRED', `${medicine.name} is a Schedule ${medicine.schedule} drug. Choose the batch to adjust.`);
    }
    if (input.kind === 'WASTAGE') await assertWitness(ctx, input.witnessId);

    if (input.kind === 'REMOVE' || input.kind === 'WRITE_OFF_EXPIRED' || input.kind === 'WASTAGE') {
      if (input.quantityChange >= 0) {
        throw businessRule('INVALID_QUANTITY', 'Quantity change for removal must be negative.');
      }
      const absChange = Math.abs(input.quantityChange);
      if (batch && batch.quantity < absChange) {
        throw businessRule('INSUFFICIENT_BATCH_STOCK', `Batch has only ${batch.quantity} units, cannot remove ${absChange}.`);
      }
      if (medicine.quantityOnHand < absChange) {
        throw businessRule('INSUFFICIENT_STOCK', `Medicine has only ${medicine.quantityOnHand} units in stock.`);
      }
    }

    return prisma.$transaction(async (tx) => {
      const adjustmentNumber = await settingsService.nextId(ctx, 'pharmacy_adjustment', tx);

      const adj = await repo.createAdjustment(
        {
          ...scope(ctx),
          ...stamp(ctx),
          adjustmentNumber,
          medicineId: input.medicineId,
          batchId: input.batchId,
          kind: input.kind,
          reason: input.reason,
          quantityChange: input.quantityChange,
          note: input.note,
          witnessId: input.kind === 'WASTAGE' ? input.witnessId : null,
        },
        tx,
      );

      // A count sets the counted quantity (of the batch when given, else the medicine), so the
      // change is worked out from the stock as it is now, inside the transaction.
      let delta = input.quantityChange;
      if (input.kind === 'COUNT') {
        const current = batch
          ? (await repo.findBatchById(ctx.user.branchId, batch.id, tx))!.quantity
          : (await repo.findMedicineById(ctx.user.branchId, medicine.id, tx))!.quantityOnHand;
        delta = input.quantityChange - current;
      }
      const newTotalStock = await repo.changeStock(medicine.id, batch?.id ?? null, delta, tx);
      if (newTotalStock === null) throw businessRule('INSUFFICIENT_STOCK', `There is not enough stock of ${medicine.name} to remove ${Math.abs(delta)}.`);

      await repo.createMovement(
        {
          ...scope(ctx),
          medicineId: medicine.id,
          batchId: input.batchId,
          type: 'ADJUSTMENT',
          quantity: delta,
          balanceAfter: newTotalStock,
          referenceId: adj.id,
          referenceNumber: adjustmentNumber,
          note: `${input.kind}: ${input.reason}`,
          createdBy: ctx.user.id,
        },
        tx,
      );
      if (batch) {
        await recordControlled(
          ctx,
          medicine,
          batch.id,
          {
            entryType: input.kind === 'WASTAGE' ? 'WASTAGE' : 'ADJUSTMENT',
            quantity: delta,
            referenceId: adj.id,
            referenceNumber: adjustmentNumber,
            witnessId: input.kind === 'WASTAGE' ? input.witnessId : null,
            note: `${input.kind}: ${input.reason}`,
          },
          tx,
        );
      }

      await auditService.record(
        ctx,
        {
          action: 'create',
          entity: 'pharmacy_adjustment',
          entityId: adj.id,
          summary: `Stock adjustment ${adjustmentNumber} on ${medicine.name}: ${input.quantityChange > 0 ? '+' : ''}${input.quantityChange} (${input.kind})`,
        },
        tx,
      );

      // Low stock check
      if (newTotalStock <= medicine.reorderLevel) {
        await publish(
          ctx,
          {
            name: 'PharmacyStockLow',
            medicineId: medicine.id,
            medicineName: medicine.name,
            currentStock: newTotalStock,
            reorderLevel: medicine.reorderLevel,
            branchId: ctx.user.branchId,
            hospitalId: ctx.user.hospitalId,
          },
          tx,
        );
      }

      return {
        id: adj.id,
        adjustmentNumber: adj.adjustmentNumber,
        medicineId: adj.medicineId,
        medicineName: adj.medicine.name,
        batchId: adj.batchId,
        kind: adj.kind,
        reason: adj.reason,
        quantityChange: adj.quantityChange,
        note: adj.note,
        witnessId: adj.witnessId,
        createdAt: adj.createdAt.toISOString(),
      };
    });
  },

};
