import { randomUUID } from 'node:crypto';
import { auditService, diffChanges } from '../../audit/index.ts';
import { businessRule, forbidden, notFound } from '../../common/errors.ts';
import { staleRecord } from '../../common/optimistic-lock.ts';
import { prisma, type Db } from '../../database/client.ts';
import { usersService } from '../auth/index.ts';
import { patientsService } from '../patients/index.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { counterRepository as counter } from './pharmacy.counter.repository.ts';
import { pharmacyRepository as repo } from './pharmacy.repository.ts';
import { scope } from './pharmacy.shared.ts';
import type { HoldSaleBody, PharmacySettingsBody } from './pharmacy.schemas.ts';

export const HELD_SALE_HOURS = 24;
export const DEFAULT_MAX_DISCOUNT_PERCENT = 10;
export const DEFAULT_MAX_REFILLS = 2;

type PaymentMode = 'CASH' | 'UPI' | 'CARD' | 'CHEQUE';
type PaymentInput = { mode: PaymentMode; amountMinor: number; reference: string | null };

// The maximum discount and the invoice terms; the defaults apply until someone saves them.
export async function settingsOf(ctx: AuthedContext, db: Db = prisma) {
  const row = await counter.findSettings(ctx.user.hospitalId, db);
  return {
    maxDiscountPercent: row?.maxDiscountPercent ?? DEFAULT_MAX_DISCOUNT_PERCENT,
    invoiceTerms: row?.invoiceTerms ?? null,
    priceSource: row?.priceSource ?? ('MEDICINE_PRICE' as const),
    mrpIncludesGst: row?.mrpIncludesGst ?? true,
    marginFloorPercent: row?.marginFloorPercent ?? 0,
    maxRefills: row?.maxRefills ?? DEFAULT_MAX_REFILLS,
    version: row?.version ?? 0,
  };
}

// A discount needs pharmacy.discount.apply, and above the hospital's maximum percentage also
// pharmacy.discount.override. A reason is always needed. Returns true when the override was used.
export async function assertDiscountAllowed(ctx: AuthedContext, discount: { discountMinor: number; subtotalMinor: number; reason: string | null }, db: Db) {
  if (discount.discountMinor <= 0) return false;
  if (!ctx.user.permissions.has('pharmacy.discount.apply')) throw forbidden('You cannot give a discount. Ask a pharmacist who can.');
  if (!discount.reason) throw businessRule('DISCOUNT_REASON_REQUIRED', 'Give the reason for the discount.');
  const { maxDiscountPercent } = await settingsOf(ctx, db);
  const overCap = discount.discountMinor * 100 > maxDiscountPercent * discount.subtotalMinor;
  if (!overCap) return false;
  if (!ctx.user.permissions.has('pharmacy.discount.override')) {
    throw businessRule('DISCOUNT_OVER_LIMIT', `A discount above ${maxDiscountPercent}% needs approval from someone who can override it.`, { maxDiscountPercent });
  }
  return true;
}

// How a walk-in sale was paid. One row, or several adding up to what is payable; cash may be
// handed over as more than its share, and the difference is the change given back. No payment sent:
// the whole amount in cash (as the day-end has always counted it).
export function settlePayments(payableMinor: number, payments: PaymentInput[], tenderedMinor: number | null) {
  const rows: PaymentInput[] = payments.length > 0 ? payments : payableMinor > 0 ? [{ mode: 'CASH', amountMinor: payableMinor, reference: null }] : [];
  const paid = rows.reduce((sum, p) => sum + p.amountMinor, 0);
  if (paid !== payableMinor) {
    throw businessRule('PAYMENT_MISMATCH', `The payments add up to ₹${(paid / 100).toFixed(2)} but the sale comes to ₹${(payableMinor / 100).toFixed(2)}.`, { payableMinor, paidMinor: paid });
  }
  const cashMinor = rows.filter((p) => p.mode === 'CASH').reduce((sum, p) => sum + p.amountMinor, 0);
  if (tenderedMinor !== null && cashMinor > 0 && tenderedMinor < cashMinor) {
    throw businessRule('TENDERED_TOO_LOW', `The cash handed over is less than the ₹${(cashMinor / 100).toFixed(2)} due in cash.`);
  }
  const tendered = cashMinor > 0 ? (tenderedMinor ?? cashMinor) : null;
  return { rows, tenderedMinor: tendered, changeMinor: tendered === null ? 0 : tendered - cashMinor };
}

// Saves the payment rows and returns them with their ids (the stable reference accounts posts on).
export async function savePayments(ctx: AuthedContext, saleId: string, rows: PaymentInput[], tx: Db) {
  const saved = rows.map((p) => ({ ...scope(ctx), id: randomUUID(), saleId, mode: p.mode, amountMinor: p.amountMinor, reference: p.reference, createdBy: ctx.user.id }));
  await counter.createPayments(saved, tx);
  return saved;
}

export const counterService = {
  // ---- Settings ----

  async getCounterSettings(ctx: AuthedContext) {
    return settingsOf(ctx);
  },

  async updateCounterSettings(ctx: AuthedContext, input: PharmacySettingsBody) {
    return prisma.$transaction(async (tx) => {
      const before = await settingsOf(ctx, tx);
      const values = { maxDiscountPercent: input.maxDiscountPercent, invoiceTerms: input.invoiceTerms, priceSource: input.priceSource, mrpIncludesGst: input.mrpIncludesGst, marginFloorPercent: input.marginFloorPercent, maxRefills: input.maxRefills };
      // Price source, GST and margin are pricing rules: they need the pricing permission as well.
      const pricingChanged = input.priceSource !== before.priceSource || input.mrpIncludesGst !== before.mrpIncludesGst || input.marginFloorPercent !== before.marginFloorPercent;
      if (pricingChanged && !ctx.user.permissions.has('pharmacy.pricing.manage')) throw forbidden('Changing how prices are taken needs permission to manage pharmacy pricing.');
      if (before.version === 0) {
        await counter.createSettings({ hospitalId: ctx.user.hospitalId, ...values, updatedBy: ctx.user.id }, tx);
      } else if (!(await counter.updateSettings(ctx.user.hospitalId, { ...values, updatedBy: ctx.user.id }, input.version, tx))) {
        throw staleRecord('pharmacy settings');
      }
      await auditService.record(
        ctx,
        {
          action: 'update',
          entity: 'pharmacy_setting',
          entityId: ctx.user.hospitalId,
          summary: `Counter settings saved (discount limit ${input.maxDiscountPercent}%, price from ${input.priceSource === 'BATCH_MRP' ? 'batch MRP' : 'medicine price'})`,
          changes: diffChanges(before, { ...before, ...values }, ['maxDiscountPercent', 'priceSource', 'mrpIncludesGst', 'marginFloorPercent', 'maxRefills']),
        },
        tx,
      );
      return settingsOf(ctx, tx);
    });
  },

  // ---- Held sales ----

  async holdSale(ctx: AuthedContext, input: HoldSaleBody) {
    if (input.patientId) await patientsService.brief(ctx, input.patientId);
    const expiresAt = new Date(Date.now() + HELD_SALE_HOURS * 3_600_000);
    const row = await counter.createHeld({ ...scope(ctx), userId: ctx.user.id, label: input.label, patientId: input.patientId, draft: input.draft, expiresAt });
    return { id: row.id, label: row.label, patientId: row.patientId, expiresAt: row.expiresAt.toISOString(), createdAt: row.createdAt.toISOString(), draft: input.draft };
  },

  // Only the user's own, and only the ones not yet expired.
  async listHeldSales(ctx: AuthedContext) {
    const now = new Date();
    await counter.deleteExpiredHeld(ctx.user.branchId, now);
    const rows = await counter.listHeld(ctx.user.branchId, ctx.user.id, now);
    const patientIds = rows.map((r) => r.patientId).filter((id): id is string => Boolean(id));
    const patients = patientIds.length > 0 ? await patientsService.briefs(ctx, patientIds) : new Map();
    return rows.map((r) => ({
      id: r.id,
      label: r.label,
      patientId: r.patientId,
      patientName: r.patientId ? (patients.get(r.patientId)?.fullName ?? null) : null,
      expiresAt: r.expiresAt.toISOString(),
      createdAt: r.createdAt.toISOString(),
      draft: r.draft as HoldSaleBody['draft'],
    }));
  },

  async deleteHeldSale(ctx: AuthedContext, id: string) {
    if (!(await counter.deleteHeld(ctx.user.branchId, ctx.user.id, id))) throw notFound('Held sale');
  },

  // ---- Credit note ----

  async getSaleReturn(ctx: AuthedContext, id: string) {
    const ret = await counter.findReturnById(ctx.user.branchId, id);
    if (!ret) throw notFound('Pharmacy return');
    // A ward return comes off the running bill; any other is paid out by the cashier.
    const ward = ret.saleId ? await repo.findIndentBySaleId(ret.saleId) : null;
    const [patient, names, { invoiceTerms }] = await Promise.all([
      ret.patientId ? patientsService.brief(ctx, ret.patientId) : null,
      usersService.names(ctx, [ret.createdBy]),
      settingsOf(ctx),
    ]);
    return {
      id: ret.id,
      returnNumber: ret.returnNumber,
      saleId: ret.saleId,
      saleNumber: ret.sale?.saleNumber ?? null,
      patientId: ret.patientId,
      patientName: patient?.fullName ?? null,
      uhid: patient?.mrn ?? null,
      totalMinor: ret.totalMinor,
      reason: ret.reason,
      refundTo: ward ? ('RUNNING_BILL' as const) : ('CASHIER' as const),
      refundMode: ward ? null : ret.refundMode,
      createdByName: ret.createdBy ? (names.get(ret.createdBy) ?? null) : null,
      terms: invoiceTerms,
      createdAt: ret.createdAt.toISOString(),
      lines: ret.lines.map((l) => ({ id: l.id, medicineId: l.medicineId, medicineName: l.medicine.name, batchId: l.batchId, batchNumber: l.batch.batchNumber, quantity: l.quantity, refundMinor: l.refundMinor })),
    };
  },
};
