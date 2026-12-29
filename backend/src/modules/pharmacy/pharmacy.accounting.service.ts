import type { AuthedContext } from '../../common/request-context.ts';
import { localParts } from '../../common/time-zone.ts';
import { hospitalToday } from './pharmacy.shared.ts';
import { pharmacyAccountingRepository as repo } from './pharmacy.accounting.repository.ts';

export const POSTING_TYPES = ['COUNTER_SALE', 'COUNTER_RETURN', 'PURCHASE', 'SUPPLIER_CREDIT', 'STOCK_WRITE_OFF'] as const;
export type PostingType = (typeof POSTING_TYPES)[number];

export interface PostingDocument {
  type: PostingType;
  id: string;
  number: string;
  // The hospital's date of the document (YYYY-MM-DD), which is the voucher date.
  day: string;
  at: string;
  totalMinor: number;
  // GST inside totalMinor: output GST on a sale, input GST on a purchase.
  taxMinor: number;
}

// For the accounts module: every pharmacy document the books post one by one, in [start, end).
// Walk-in counter sales and their returns, goods received, supplier credits and stock written off.
// Sales to patients are on a bill, so billing posts them and they are not listed here.
export const accountingService = {
  async postingDocuments(ctx: AuthedContext, range: { start: Date; end: Date }): Promise<PostingDocument[]> {
    const { timezone } = await hospitalToday(ctx);
    const branchId = ctx.user.branchId;
    const [sales, returns, purchases, credits, losses] = await Promise.all([
      repo.counterSales(branchId, range),
      repo.counterReturns(branchId, range),
      repo.purchases(branchId, range),
      repo.supplierCredits(branchId, range),
      repo.stockLosses(branchId, range),
    ]);
    const shape = (type: PostingType, rows: typeof sales): PostingDocument[] =>
      rows.map((r) => ({ type, id: r.id, number: r.number, day: localParts(timezone, r.at).day, at: r.at.toISOString(), totalMinor: Number(r.total ?? 0), taxMinor: Number(r.tax ?? 0) }));
    return [
      ...shape('COUNTER_SALE', sales),
      ...shape('COUNTER_RETURN', returns),
      ...shape('PURCHASE', purchases),
      ...shape('SUPPLIER_CREDIT', credits),
      ...shape('STOCK_WRITE_OFF', losses),
    ].filter((d) => d.totalMinor > 0);
  },
};
