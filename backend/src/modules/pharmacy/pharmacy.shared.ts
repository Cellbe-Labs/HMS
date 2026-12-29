import { businessRule } from '../../common/errors.ts';
import { publish } from '../../common/events.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { todayIn } from '../../common/time-zone.ts';
import { prisma, type Db } from '../../database/client.ts';
import { usersService } from '../auth/index.ts';
import { inventoryService } from '../inventory/index.ts';
import { settingsService } from '../settings/index.ts';
import { staffService } from '../staff/index.ts';
import { pharmacyRepository as repo } from './pharmacy.repository.ts';
import { assertBatchSellable } from './pharmacy.stockguard.ts';
import { freeUnits, marginPercent, priceSale, splitByWeight, unitPriceFor, type DiscountInput } from './pharmacy.pricing.ts';
import { listTermsFor, loadPricingContext } from './pharmacy.pricing.context.ts';

export const stamp = (ctx: AuthedContext) => ({ createdBy: ctx.user.id, updatedBy: ctx.user.id });
export const scope = (ctx: AuthedContext) => ({ hospitalId: ctx.user.hospitalId, branchId: ctx.user.branchId });

// The hospital's date today (YYYY-MM-DD), and that date as a UTC midnight, the way expiry dates
// are stored: a batch whose expiry date is before it has expired. Never the server's own clock.
export async function hospitalToday(ctx: AuthedContext) {
  const { timezone } = await settingsService.getHospitalSummary(ctx.user.hospitalId);
  const day = todayIn(timezone);
  return { timezone, day, date: new Date(`${day}T00:00:00.000Z`) };
}

export const addDays = (date: Date, days: number) => {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
};

export const expiryState = (expiryDate: Date, today: Date) => ({
  isExpired: expiryDate < today,
  isNearExpiry: expiryDate >= today && expiryDate <= addDays(today, 30),
});

// What was already returned on each sale line. Newer return lines name their sale line; older ones
// only the medicine and batch, so they fill that medicine and batch's lines in order. Two lines
// of the same medicine and batch each keep their own limit.
export function returnedPerLine(
  lines: { id: string; medicineId: string; batchId: string; quantity: number }[],
  returns: { saleLineId: string | null; medicineId: string; batchId: string; quantity: number }[],
) {
  const out = new Map(lines.map((l) => [l.id, 0]));
  for (const r of returns) {
    if (r.saleLineId && out.has(r.saleLineId)) out.set(r.saleLineId, out.get(r.saleLineId)! + r.quantity);
  }
  for (const r of returns) {
    if (r.saleLineId && out.has(r.saleLineId)) continue;
    let left = r.quantity;
    for (const l of lines) {
      if (left === 0) break;
      if (l.medicineId !== r.medicineId || l.batchId !== r.batchId) continue;
      const take = Math.min(left, l.quantity - out.get(l.id)!);
      out.set(l.id, out.get(l.id)! + take);
      left -= take;
    }
  }
  return out;
}

export function allocateFirstExpiry(batches: { id: string; quantity: number }[], quantity: number) {
  const takes: { batchId: string; quantity: number }[] = [];
  let left = quantity;
  for (const batch of batches) {
    if (left === 0) break;
    const take = Math.min(batch.quantity, left);
    if (take > 0) {
      takes.push({ batchId: batch.id, quantity: take });
      left -= take;
    }
  }
  return left === 0 ? takes : null;
}

// A basic drug-allergy check: the medicine's name or generic name contains an allergen recorded
// for the patient. A full interaction check is Later.
export function allergyMatches(allergies: string[], medicine: { name: string; genericName: string | null }) {
  const names = [medicine.name, medicine.genericName ?? ''].map((n) => n.toLowerCase());
  return allergies.map((a) => a.trim()).filter((a) => a !== '' && names.some((n) => n.includes(a.toLowerCase())));
}

export type Indent = NonNullable<Awaited<ReturnType<typeof repo.findIndentById>>>;

// ---- Controlled-drug register ----------------------------------------------------

export type Schedule = 'H' | 'H1' | 'X' | 'NDPS';
export type RegisterEntryType = 'PURCHASE' | 'DISPENSE' | 'SALE' | 'RETURN' | 'ADJUSTMENT' | 'WASTAGE' | 'SUPPLIER_RETURN';

// Days before expiry from which stock may go back to the supplier (expired stock always may).
export const SUPPLIER_RETURN_WINDOW_DAYS = 90;

// A scheduled medicine handed over needs who prescribed it, by name and council registration.
export function needsPrescriber(schedule: Schedule | null | undefined, prescriber: { name: string | null; registrationNumber: string | null }) {
  return Boolean(schedule) && (!prescriber.name || !prescriber.registrationNumber);
}

// One register row for a stock change of a scheduled medicine, with the batch's balance after it,
// inside the caller's transaction. Nothing for a medicine without a schedule.
export async function recordControlled(
  ctx: AuthedContext,
  medicine: { id: string; schedule: Schedule | null },
  batchId: string,
  entry: {
    entryType: RegisterEntryType;
    quantity: number;
    referenceId: string;
    referenceNumber: string;
    patientId?: string | null;
    prescriberName?: string | null;
    prescriberRegistrationNumber?: string | null;
    witnessId?: string | null;
    note?: string | null;
  },
  tx: Db,
) {
  if (!medicine.schedule) return;
  const batchBalanceAfter = await repo.batchBalance(batchId, tx);
  await repo.createRegisterEntry(
    {
      ...scope(ctx),
      ...stamp(ctx),
      medicineId: medicine.id,
      batchId,
      schedule: medicine.schedule,
      batchBalanceAfter,
      ...entry,
      patientId: entry.patientId ?? null,
      prescriberName: entry.prescriberName ?? null,
      prescriberRegistrationNumber: entry.prescriberRegistrationNumber ?? null,
      witnessId: entry.witnessId ?? null,
      note: entry.note ?? null,
    },
    tx,
  );
}

export type Prescriber = { name: string | null; registrationNumber: string | null };

export type SaleItem = {
  medicineId: string;
  batchId?: string | null;
  batchOverrideReason?: string | null;
  quantity: number;
  prescriptionItemId?: string | null;
  substitutionReason?: string | null;
  // A discount on this line (a percentage or a fixed amount), taken off before GST.
  discountPercent?: number | null;
  discountMinor?: number | null;
};

// Tax split for an intra-state sale: two equal halves that always add up to the line tax.
export const gstSplit = (taxMinor: number) => {
  const cgstMinor = Math.floor(taxMinor / 2);
  return { cgstMinor, sgstMinor: taxMinor - cgstMinor };
};

// The lines of a dispense or counter sale, inside the caller's transaction. Each line is priced
// from the medicine master and keeps that price and tax; expired batches are refused; a recorded
// drug allergy stops the sale until a reason is given; stock is taken with conditional updates
// so two counters can never sell the same units.
// The bill head a ward indent line goes under, from the medicine's form and category: injections
// and IV fluids, consumables (syringes, gloves, dressings ...), else medicines.
export function wardBillCategory(medicine: { form: string; category?: string | null }) {
  const text = `${medicine.form} ${medicine.category ?? ''}`;
  if (/\b(inj|injection|infusion|iv|i\.v\.|vial|ampoule|ampule|amp)\b/i.test(text)) return 'INJECTION_IV';
  if (/\b(consumables?|surgical|disposables?|syringe|needle|gloves?|dressing|gauze|bandage|catheter|cannula|tube|suture|kit)\b/i.test(text)) return 'CONSUMABLE';
  return 'PHARMACY';
}

export async function sellLines(
  ctx: AuthedContext,
  items: SaleItem[],
  opts: {
    allergies: string[];
    allergyOverrideReason: string | null;
    movementType: 'DISPENSE' | 'SALE';
    referenceId: string;
    referenceNumber: string;
    note: string;
    patientId: string | null;
    prescriber: Prescriber;
    // A discount on the whole sale, shared over its lines before GST.
    billDiscount?: DiscountInput;
    // Step 3: price the sale from this list (null: general price) and give free goods under running schemes.
    priceListId?: string | null;
    schemes?: boolean;
    // Pass the sale's margin reason (null when none) to enforce the margin floor; left out, it is not checked.
    marginOverrideReason?: string | null;
    // Stock comes only from this counter store: null is the main store, an id that store, undefined any store.
    storeId?: string | null;
  },
  tx: Db,
) {
  const { date: today } = await hospitalToday(ctx);
  const pc = await loadPricingContext(ctx, { medicineIds: [...new Set(items.map((i) => i.medicineId))], priceListId: opts.priceListId ?? null, today, useSchemes: opts.schemes ?? false }, tx);
  const schemeLabelOf = (medicineId: string) => {
    const s = pc.schemes.get(medicineId);
    return s ? `Buy ${s.buyQty} get ${s.freeQty} free` : null;
  };

  const picked: {
    item: SaleItem;
    medicine: NonNullable<Awaited<ReturnType<typeof repo.findMedicineById>>>;
    batch: { id: string; batchNumber: string; quantity: number; mrpMinor: number; unitCostMinor: number; markdownPercent: number };
    overrideReason: string | null;
    scheme?: string;
  }[] = [];
  for (const item of items) {
    const medicine = await repo.findMedicineById(ctx.user.branchId, item.medicineId, tx);
    if (!medicine || !medicine.isActive) throw businessRule('INVALID_MEDICINE', 'One of the medicines is inactive or not found.');
    const inDate = await repo.findAvailableBatchesForMedicine(ctx.user.branchId, medicine.id, today, tx, opts.storeId);
    if (!item.batchId) {
      // First expiry, first out: the earliest-expiring in-date batches go first.
      const takes = allocateFirstExpiry(inDate, item.quantity);
      if (!takes) {
        const left = inDate.reduce((sum, b) => sum + b.quantity, 0);
        throw businessRule('INSUFFICIENT_STOCK', `Not enough ${medicine.name} in date: ${left} left, ${item.quantity} asked for.`);
      }
      // A fixed line discount is shared over the batches by quantity; a percentage applies to each.
      const shares = item.discountMinor ? splitByWeight(item.discountMinor, takes.map((t) => t.quantity)) : null;
      takes.forEach((take, i) => {
        picked.push({
          item: { ...item, quantity: take.quantity, discountMinor: shares ? shares[i]! : item.discountMinor },
          medicine,
          batch: inDate.find((b) => b.id === take.batchId)!,
          overrideReason: null as string | null,
        });
      });
      // Free goods under a running scheme come from the stock left after what is sold, first expiry first.
      const scheme = pc.schemes.get(medicine.id);
      const free = scheme ? freeUnits(item.quantity, scheme.buyQty, scheme.freeQty) : 0;
      if (free > 0) {
        const remaining = inDate.map((b) => ({ id: b.id, quantity: b.quantity - (takes.find((t) => t.batchId === b.id)?.quantity ?? 0) }));
        for (const t of allocateFirstExpiry(remaining, free) ?? []) {
          picked.push({ item: { medicineId: medicine.id, quantity: t.quantity }, medicine, batch: inDate.find((b) => b.id === t.batchId)!, overrideReason: null, scheme: schemeLabelOf(medicine.id)! });
        }
      }
      continue;
    }
    const batch = await repo.findBatchById(ctx.user.branchId, item.batchId, tx);
    if (!batch || batch.medicineId !== medicine.id) throw businessRule('INVALID_BATCH', `Choose a batch of ${medicine.name}.`);
    if (opts.storeId !== undefined && (batch.storeId ?? null) !== opts.storeId) {
      throw businessRule('BATCH_NOT_IN_STORE', `Batch ${batch.batchNumber} of ${medicine.name} is not in the counter store.`);
    }
    if (batch.expiryDate < today) {
      throw businessRule('EXPIRED_BATCH', `Batch ${batch.batchNumber} of ${medicine.name} expired on ${batch.expiryDate.toISOString().slice(0, 10)}. Expired stock is never sold.`);
    }
    assertBatchSellable(batch, medicine.name);
    const earliest = inDate[0];
    const skipsEarlier = Boolean(earliest && earliest.id !== batch.id && earliest.expiryDate < batch.expiryDate);
    if (skipsEarlier && !item.batchOverrideReason) {
      throw businessRule(
        'BATCH_OVERRIDE_REASON_REQUIRED',
        `Batch ${earliest!.batchNumber} of ${medicine.name} expires first (${earliest!.expiryDate.toISOString().slice(0, 10)}). Use it first, or give the reason for choosing batch ${batch.batchNumber}.`,
        { medicineId: medicine.id },
      );
    }
    picked.push({ item, medicine, batch, overrideReason: skipsEarlier ? item.batchOverrideReason! : null });
    const scheme = pc.schemes.get(medicine.id);
    const free = scheme ? freeUnits(item.quantity, scheme.buyQty, scheme.freeQty) : 0;
    if (free > 0 && batch.quantity >= item.quantity + free) {
      picked.push({ item: { medicineId: medicine.id, quantity: free }, medicine, batch, overrideReason: null, scheme: schemeLabelOf(medicine.id)! });
    }
  }

  const controlled = picked.find(({ medicine }) => needsPrescriber(medicine.schedule, opts.prescriber));
  if (controlled) {
    throw businessRule(
      'PRESCRIBER_REQUIRED',
      `${controlled.medicine.name} is a Schedule ${controlled.medicine.schedule} drug. Enter the prescriber's name and registration number for the register.`,
      { medicineId: controlled.medicine.id },
    );
  }

  const allergyWarnings = picked
    .map(({ medicine }) => ({ medicineId: medicine.id, medicine: medicine.name, allergens: allergyMatches(opts.allergies, medicine) }))
    .filter((w) => w.allergens.length > 0);
  if (allergyWarnings.length > 0 && !opts.allergyOverrideReason) {
    const list = allergyWarnings.map((w) => `${w.medicine} (${w.allergens.join(', ')})`).join('; ');
    throw businessRule('ALLERGY_WARNING', `The patient has a recorded allergy that matches: ${list}. Check with the doctor, then give the reason to dispense anyway.`, { allergyWarnings });
  }

  // Price every pick first: line discounts, then the whole-bill discount, then GST on what is left.
  // The unit price comes from the price source, the price list and the batch's markdown (a free scheme unit is nil).
  const unitOf = picked.map((p) => {
    if (p.scheme) return { unitMinor: 0, source: 'MEDICINE_PRICE' as const, inclusive: false };
    return unitPriceFor({
      medicinePriceMinor: p.medicine.priceMinor,
      taxPercent: p.medicine.taxPercent,
      mrpMinor: p.batch.mrpMinor ?? 0,
      markdownPercent: p.batch.markdownPercent ?? 0,
      source: pc.source,
      mrpIncludesGst: pc.mrpIncludesGst,
      ...listTermsFor(pc, p.medicine.id),
    });
  });
  const grossOf = picked.map((p, i) => p.item.quantity * unitOf[i]!.unitMinor);
  const priced = priceSale(
    picked.map((p, i) => {
      const gross = grossOf[i]!;
      const wanted = p.item.discountPercent ? Math.round((gross * p.item.discountPercent) / 100) : (p.item.discountMinor ?? 0);
      return {
        grossMinor: gross,
        lineDiscountMinor: Math.min(Math.max(wanted, 0), gross),
        taxPercent: p.medicine.taxPercent,
        ...(unitOf[i]!.inclusive ? { inclusiveGrossMinor: p.item.quantity * p.batch.mrpMinor } : {}),
      };
    }),
    opts.billDiscount ?? {},
  );

  // Margin floor: after discounts, a line sold below it needs a reason (only where the caller asks for the check).
  const marginWarnings: { medicineId: string; medicine: string; marginPercent: number }[] = [];
  if (pc.marginFloorPercent > 0) {
    picked.forEach((p, i) => {
      if (p.scheme) return;
      const net = priced.lines[i]!.taxableMinor;
      const margin = marginPercent(Math.round(net / p.item.quantity), p.batch.unitCostMinor ?? 0);
      if (margin !== null && margin < pc.marginFloorPercent) marginWarnings.push({ medicineId: p.medicine.id, medicine: p.medicine.name, marginPercent: margin });
    });
    if (marginWarnings.length > 0 && opts.marginOverrideReason !== undefined && !opts.marginOverrideReason) {
      const list = marginWarnings.map((w) => `${w.medicine} (${w.marginPercent}%)`).join('; ');
      throw businessRule('MARGIN_BELOW_FLOOR', `Below the ${pc.marginFloorPercent}% margin floor: ${list}. Give the reason to sell anyway.`, { marginWarnings, marginFloorPercent: pc.marginFloorPercent });
    }
  }

  let subtotalMinor = 0;
  let taxMinor = 0;
  const saleLines = [];
  const billItems = [];
  for (const [index, { item, medicine, batch, overrideReason, scheme }] of picked.entries()) {
    const price = priced.lines[index]!;
    const unit = unitOf[index]!;
    const gross = grossOf[index]!;
    const lineDiscountMinor = Math.min(Math.max(item.discountPercent ? Math.round((gross * item.discountPercent) / 100) : (item.discountMinor ?? 0), 0), gross);
    const balance = await repo.changeStock(medicine.id, batch.id, -item.quantity, tx);
    if (balance === null) {
      throw businessRule('INSUFFICIENT_STOCK', `Not enough ${medicine.name} in batch ${batch.batchNumber}: ${batch.quantity} left, ${item.quantity} asked for.`);
    }
    const lineTax = price.taxMinor;
    subtotalMinor += gross;
    taxMinor += lineTax;
    saleLines.push({
      ...scope(ctx),
      medicineId: medicine.id,
      batchId: batch.id,
      prescriptionItemId: item.prescriptionItemId ?? null,
      quantity: item.quantity,
      unitPriceMinor: unit.unitMinor,
      taxPercent: medicine.taxPercent,
      hsnCode: medicine.hsnCode ?? null,
      taxMinor: lineTax,
      discountMinor: lineDiscountMinor,
      billDiscountShareMinor: price.billDiscountShareMinor,
      mrpMinor: batch.mrpMinor ?? 0,
      priceSource: unit.source,
      markdownPercent: scheme ? 0 : (batch.markdownPercent ?? 0),
      isScheme: Boolean(scheme),
      schemeLabel: scheme ?? null,
      totalMinor: price.totalMinor,
      substitutionReason: item.substitutionReason ?? null,
      batchOverrideReason: overrideReason,
    });
    billItems.push({
      code: medicine.code,
      name: medicine.name,
      category: 'PHARMACY',
      wardCategory: wardBillCategory(medicine),
      hsnSac: medicine.hsnCode ?? null,
      quantity: item.quantity,
      unitPriceMinor: unit.unitMinor,
      taxName: medicine.taxPercent > 0 ? `GST ${medicine.taxPercent}%` : null,
      taxRateBasisPoints: medicine.taxPercent * 100,
      discountMinor: lineDiscountMinor + price.billDiscountShareMinor,
      taxMinor: lineTax,
      totalMinor: price.totalMinor,
    });
    await repo.createMovement(
      {
        ...scope(ctx),
        medicineId: medicine.id,
        batchId: batch.id,
        type: opts.movementType,
        quantity: -item.quantity,
        balanceAfter: balance,
        referenceId: opts.referenceId,
        referenceNumber: opts.referenceNumber,
        note: opts.note,
        createdBy: ctx.user.id,
      },
      tx,
    );
    await recordControlled(
      ctx,
      medicine,
      batch.id,
      {
        entryType: opts.movementType,
        quantity: -item.quantity,
        referenceId: opts.referenceId,
        referenceNumber: opts.referenceNumber,
        patientId: opts.patientId,
        prescriberName: opts.prescriber.name,
        prescriberRegistrationNumber: opts.prescriber.registrationNumber,
        note: opts.note,
      },
      tx,
    );
    if (balance <= medicine.reorderLevel) {
      await publish(
        ctx,
        { name: 'PharmacyStockLow', medicineId: medicine.id, medicineName: medicine.name, currentStock: balance, reorderLevel: medicine.reorderLevel, branchId: ctx.user.branchId, hospitalId: ctx.user.hospitalId },
        tx,
      );
    }
  }
  return {
    saleLines,
    billItems,
    subtotalMinor,
    // Everything taken off before GST: the lines' own discounts and the whole-bill one.
    discountMinor: priced.lineDiscountMinor + priced.billDiscountMinor,
    billDiscountMinor: priced.billDiscountMinor,
    taxMinor,
    totalMinor: priced.totalMinor,
    allergyWarnings,
    marginWarnings,
    priceListName: pc.list?.name ?? null,
  };
}

// Wastage is destroyed in front of a second staff user: an active login of this hospital, not the
// person recording it.
export async function assertWitness(ctx: AuthedContext, witnessId: string | null) {
  if (!witnessId) throw businessRule('WITNESS_REQUIRED', 'Wastage needs a witness. Choose the staff member who saw it destroyed.');
  if (witnessId === ctx.user.id) throw businessRule('WITNESS_SELF', 'The witness must be someone other than you.');
  const witness = await usersService.get(ctx, witnessId).catch(() => null);
  if (!witness || !witness.isActive) throw businessRule('INVALID_WITNESS', 'Choose an active staff member as the witness.');
}

// The prescriber as typed, else the visit's doctor as their staff record has them.
export async function prescriberFor(ctx: AuthedContext, input: { prescriberName: string | null; prescriberRegistrationNumber: string | null }, doctorId: string): Promise<Prescriber> {
  if (input.prescriberName && input.prescriberRegistrationNumber) return { name: input.prescriberName, registrationNumber: input.prescriberRegistrationNumber };
  const doctor = await Promise.resolve()
    .then(() => staffService.prescriber(ctx, doctorId))
    .catch(() => null);
  return { name: input.prescriberName ?? doctor?.fullName ?? null, registrationNumber: input.prescriberRegistrationNumber ?? doctor?.registrationNumber ?? null };
}

// The pharmacist making a sale, as their staff record has them: null unless they are a pharmacist with a council registration.
export async function pharmacistOf(ctx: AuthedContext) {
  const p = await staffService.pharmacistFor(ctx, ctx.user.id);
  return { pharmacistName: p?.fullName ?? null, pharmacistRegistrationNumber: p?.registrationNumber ?? null };
}

export const dayOf = (d: Date) => d.toISOString().slice(0, 10);

// Supplier id -> name, from the store's supplier list.
export async function supplierNames(ctx: AuthedContext, ids: string[], db: Db = prisma) {
  const unique = [...new Set(ids)];
  const rows = await Promise.all(unique.map((id) => inventoryService.findSupplier(ctx.user.hospitalId, id, db)));
  return new Map(rows.filter((s): s is NonNullable<typeof s> => Boolean(s)).map((s) => [s.id, s.name]));
}

export type SupplierReturn = NonNullable<Awaited<ReturnType<typeof repo.findSupplierReturnById>>>;

export const allergyNote = (warnings: { medicine: string; allergens: string[] }[], reason: string | null) =>
  warnings.length > 0 ? `; given despite recorded allergy (${warnings.map((w) => w.allergens.join(', ')).join('; ')}): ${reason}` : '';

