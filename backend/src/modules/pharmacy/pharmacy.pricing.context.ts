import { businessRule } from '../../common/errors.ts';
import type { Db } from '../../database/client.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { counterRepository as counter } from './pharmacy.counter.repository.ts';
import { pricingRepository as pricing } from './pharmacy.pricing.repository.ts';
import type { PriceSourceName } from './pharmacy.pricing.ts';

export type PricingContext = {
  source: PriceSourceName;
  mrpIncludesGst: boolean;
  marginFloorPercent: number;
  list: { id: string; name: string; discountPercent: number } | null;
  // medicineId -> that medicine's own price (before GST) or percentage off on the chosen list
  overrides: Map<string, { priceMinor: number | null; discountPercent: number | null }>;
  // medicineId -> the running "buy X get Y free" scheme giving the most free goods per pack bought
  schemes: Map<string, { buyQty: number; freeQty: number }>;
};

// What the counter needs to price a sale: its settings, the chosen price list and the schemes running
// today. With no list, no schemes and the default settings this changes nothing about the price.
export async function loadPricingContext(
  ctx: AuthedContext,
  input: { medicineIds: string[]; priceListId: string | null; today: Date; useSchemes: boolean },
  db: Db,
): Promise<PricingContext> {
  const settings = await counter.findSettings(ctx.user.hospitalId, db);
  let list: PricingContext['list'] = null;
  const overrides: PricingContext['overrides'] = new Map();
  if (input.priceListId) {
    const row = await pricing.findPriceList(ctx.user.branchId, input.priceListId, db);
    if (!row || !row.isActive) throw businessRule('INVALID_PRICE_LIST', 'That price list is not available. Choose another or sell at the general price.');
    list = { id: row.id, name: row.name, discountPercent: row.discountPercent };
    for (const item of await pricing.priceListItemsFor(row.id, input.medicineIds, db)) overrides.set(item.medicineId, { priceMinor: item.priceMinor, discountPercent: item.discountPercent });
  }
  const schemes: PricingContext['schemes'] = new Map();
  if (input.useSchemes && input.medicineIds.length > 0) {
    for (const s of await pricing.activeSchemesFor(ctx.user.branchId, input.medicineIds, input.today, db)) {
      const best = schemes.get(s.medicineId);
      // The better scheme is the one that gives more free for each unit bought.
      if (!best || s.freeQty / s.buyQty > best.freeQty / best.buyQty) schemes.set(s.medicineId, { buyQty: s.buyQty, freeQty: s.freeQty });
    }
  }
  return {
    source: settings?.priceSource ?? 'MEDICINE_PRICE',
    mrpIncludesGst: settings?.mrpIncludesGst ?? true,
    marginFloorPercent: settings?.marginFloorPercent ?? 0,
    list,
    overrides,
    schemes,
  };
}

// The list terms for one medicine: its own price, else its own percentage, else the list's percentage.
export function listTermsFor(pc: PricingContext, medicineId: string) {
  if (!pc.list) return { listOverrideMinor: null, listPercent: 0 };
  const own = pc.overrides.get(medicineId);
  return { listOverrideMinor: own?.priceMinor ?? null, listPercent: own?.discountPercent ?? pc.list.discountPercent };
}
