// Counter-sale pricing in whole paise. Discounts come off the value before GST, so the tax is on
// what the customer actually pays for. Pure functions, so the same maths can be tested alone.

export type DiscountInput = { percent?: number | null; minor?: number | null };

// A discount on a value: a percentage (rounded to the paisa) or a fixed amount, never above the value.
export function discountOn(valueMinor: number, d: DiscountInput) {
  const wanted = d.percent ? Math.round((valueMinor * d.percent) / 100) : (d.minor ?? 0);
  return Math.min(Math.max(wanted, 0), valueMinor);
}

// Splits an amount over weights in proportion; the last non-empty weight takes the rounding rest,
// so the parts always add up to the amount.
export function splitByWeight(total: number, weights: number[]) {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum === 0 || total === 0) return weights.map(() => 0);
  const lastIndex = weights.reduce((last, w, i) => (w > 0 ? i : last), 0);
  let given = 0;
  return weights.map((w, i) => {
    if (i === lastIndex) return total - given;
    const part = Math.floor((total * w) / sum);
    given += part;
    return part;
  });
}

// A batch MRP already holds GST (as it is printed on the pack in India). Backs the tax out of one unit:
// the taxable rate is the MRP over (1 + GST), to the paisa, and the tax is the rest, so the customer
// pays exactly the MRP when nothing is taken off.
export function backOutGst(mrpMinor: number, taxPercent: number) {
  const taxableMinor = Math.round((mrpMinor * 100) / (100 + taxPercent));
  return { taxableMinor, taxMinor: mrpMinor - taxableMinor };
}

// inclusiveGrossMinor: the quantity times the MRP, for a line priced from a GST-inclusive MRP. While
// nothing is taken off the line, its tax is whatever makes the line add up to exactly that.
export type PricedPick = { grossMinor: number; lineDiscountMinor: number; taxPercent: number; inclusiveGrossMinor?: number };

// Prices the picks of one sale: the whole-bill discount is shared over the picks by their value
// after the line discounts, then GST is worked out on what is left.
export function priceSale(picks: PricedPick[], bill: DiscountInput) {
  const afterLine = picks.map((p) => p.grossMinor - p.lineDiscountMinor);
  const billDiscountMinor = discountOn(
    afterLine.reduce((a, b) => a + b, 0),
    bill,
  );
  const shares = splitByWeight(billDiscountMinor, afterLine);
  const lines = picks.map((p, i) => {
    const taxableMinor = afterLine[i]! - shares[i]!;
    const untouched = p.inclusiveGrossMinor !== undefined && taxableMinor === p.grossMinor;
    const taxMinor = untouched ? p.inclusiveGrossMinor! - taxableMinor : Math.round((taxableMinor * p.taxPercent) / 100);
    return { billDiscountShareMinor: shares[i]!, taxableMinor, taxMinor, totalMinor: taxableMinor + taxMinor };
  });
  const sum = (f: (l: (typeof lines)[number], i: number) => number) => lines.reduce((a, l, i) => a + f(l, i), 0);
  return {
    lines,
    billDiscountMinor,
    grossMinor: picks.reduce((a, p) => a + p.grossMinor, 0),
    lineDiscountMinor: picks.reduce((a, p) => a + p.lineDiscountMinor, 0),
    taxMinor: sum((l) => l.taxMinor),
    totalMinor: sum((l) => l.totalMinor),
  };
}

// A counter sale paid at the till is rounded to the whole rupee; the difference is the round-off line.
export const roundToRupee = (totalMinor: number) => Math.round(totalMinor / 100) * 100;

// ---- Where a line's unit price comes from (step 3) ---------------------------------------------

export type PriceSourceName = 'MEDICINE_PRICE' | 'BATCH_MRP';
// What is stored on the sale line, so an old invoice stays readable if the setting changes later.
export type LinePriceSource = 'MEDICINE_PRICE' | 'BATCH_MRP' | 'BATCH_MRP_INCL_GST';

const percentOff = (valueMinor: number, percent: number) => Math.round((valueMinor * (100 - percent)) / 100);

// The price of one unit before GST. Order: the price source (medicine price, or the batch's MRP with
// its GST backed out), then the price list (a medicine's own price or percentage, else the list's
// percentage), then the batch's near-expiry markdown. Discounts are taken later, by priceSale.
// `inclusive` is true only while the unit is exactly the MRP less its GST, so the customer pays the MRP.
export function unitPriceFor(i: {
  medicinePriceMinor: number;
  taxPercent: number;
  mrpMinor: number;
  markdownPercent: number;
  source: PriceSourceName;
  mrpIncludesGst: boolean;
  listOverrideMinor: number | null;
  listPercent: number;
}) {
  let unitMinor = i.medicinePriceMinor;
  let label: LinePriceSource = 'MEDICINE_PRICE';
  let inclusive = false;
  if (i.source === 'BATCH_MRP' && i.mrpMinor > 0) {
    if (i.mrpIncludesGst) {
      unitMinor = backOutGst(i.mrpMinor, i.taxPercent).taxableMinor;
      label = 'BATCH_MRP_INCL_GST';
      inclusive = true;
    } else {
      unitMinor = i.mrpMinor;
      label = 'BATCH_MRP';
    }
  }
  if (i.listOverrideMinor !== null) {
    unitMinor = i.listOverrideMinor;
    inclusive = false;
  } else if (i.listPercent > 0) {
    unitMinor = percentOff(unitMinor, i.listPercent);
    inclusive = false;
  }
  if (i.markdownPercent > 0) {
    unitMinor = percentOff(unitMinor, i.markdownPercent);
    inclusive = false;
  }
  return { unitMinor, source: label, inclusive };
}

// Free units for a quantity bought under a "buy X get Y" scheme: Y for every whole X.
export const freeUnits = (quantity: number, buyQty: number, freeQty: number) => (buyQty > 0 && quantity >= buyQty ? Math.floor(quantity / buyQty) * freeQty : 0);

// Margin as a percentage of the selling price, to a whole number; null when there is no price or cost.
export const marginPercent = (priceMinor: number, costMinor: number | null) =>
  costMinor === null || costMinor <= 0 || priceMinor <= 0 ? null : Math.round(((priceMinor - costMinor) * 100) / priceMinor);
