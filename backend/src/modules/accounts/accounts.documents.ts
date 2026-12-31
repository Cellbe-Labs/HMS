import type { PostingLine, SystemKey } from './accounts.service.ts';

// One pharmacy document as the books see it. `type` is the document kind, `taxMinor` the GST inside
// totalMinor (output GST on a sale, input GST on a purchase).
export interface PostableDocument {
  type: 'COUNTER_SALE' | 'COUNTER_RETURN' | 'PURCHASE' | 'SUPPLIER_CREDIT' | 'STOCK_WRITE_OFF' | 'SUPPLIER_PAYMENT' | 'CREDIT_SALE' | 'CREDIT_RECEIPT';
  id: string;
  number: string;
  day: string;
  totalMinor: number;
  taxMinor: number;
  // SUPPLIER_PAYMENT and CREDIT_RECEIPT: how it was paid (CASH, else bank).
  mode?: string;
}

export const REF_TYPES: Record<PostableDocument['type'], string> = {
  COUNTER_SALE: 'PHARMACY_COUNTER_SALE',
  COUNTER_RETURN: 'PHARMACY_COUNTER_RETURN',
  PURCHASE: 'PHARMACY_PURCHASE',
  SUPPLIER_CREDIT: 'PHARMACY_SUPPLIER_CREDIT',
  STOCK_WRITE_OFF: 'PHARMACY_STOCK_WRITE_OFF',
  SUPPLIER_PAYMENT: 'PHARMACY_SUPPLIER_PAYMENT',
  CREDIT_SALE: 'PHARMACY_CREDIT_SALE',
  CREDIT_RECEIPT: 'PHARMACY_CREDIT_RECEIPT',
};

export const refTypeOf = (d: Pick<PostableDocument, 'type'>) => REF_TYPES[d.type];

const LABELS: Record<PostableDocument['type'], string> = {
  COUNTER_SALE: 'Counter sale',
  COUNTER_RETURN: 'Counter sale return',
  PURCHASE: 'Medicines received',
  SUPPLIER_CREDIT: 'Supplier credit',
  STOCK_WRITE_OFF: 'Stock written off',
  SUPPLIER_PAYMENT: 'Supplier payment',
  CREDIT_SALE: 'Sale on account',
  CREDIT_RECEIPT: 'Payment received on account sale',
};

export const documentNarration = (d: Pick<PostableDocument, 'type' | 'number'>) => `${LABELS[d.type]} ${d.number}`;

// Counter sales, purchases and credits post as the day-end journal does; stock written off goes to the
// stock loss ledger against purchases (the books count stock periodically); a supplier payment clears
// payables against cash or bank.
export function documentEntries(ledgers: Record<SystemKey, string>, d: PostableDocument): PostingLine[] {
  const out: PostingLine[] = [];
  const push = (key: SystemKey, signed: number) => {
    if (signed !== 0) out.push({ ledgerId: ledgers[key], debitMinor: signed > 0 ? signed : 0, creditMinor: signed < 0 ? -signed : 0 });
  };
  const net = d.totalMinor - d.taxMinor;
  switch (d.type) {
    case 'COUNTER_SALE':
      push('CASH', d.totalMinor);
      push('PHARMACY_INCOME', -net);
      push('GST_OUTPUT', -d.taxMinor);
      break;
    case 'COUNTER_RETURN':
      push('PHARMACY_INCOME', net);
      push('GST_OUTPUT', d.taxMinor);
      push('CASH', -d.totalMinor);
      break;
    case 'PURCHASE':
      push('PHARMACY_PURCHASES', net);
      push('GST_INPUT', d.taxMinor);
      push('SUPPLIERS_PAYABLE', -d.totalMinor);
      break;
    case 'SUPPLIER_CREDIT':
      push('SUPPLIERS_PAYABLE', d.totalMinor);
      push('PHARMACY_PURCHASES', -d.totalMinor);
      break;
    case 'STOCK_WRITE_OFF':
      push('STOCK_LOSS', d.totalMinor);
      push('PHARMACY_PURCHASES', -d.totalMinor);
      break;
    case 'SUPPLIER_PAYMENT':
      push('SUPPLIERS_PAYABLE', d.totalMinor);
      push(d.mode === 'CASH' ? 'CASH' : 'BANK', -d.totalMinor);
      break;
    case 'CREDIT_SALE':
      push('PHARMACY_RECEIVABLES', d.totalMinor);
      push('PHARMACY_INCOME', -net);
      push('GST_OUTPUT', -d.taxMinor);
      break;
    case 'CREDIT_RECEIPT':
      push(d.mode === 'CASH' ? 'CASH' : 'BANK', d.totalMinor);
      push('PHARMACY_RECEIVABLES', -d.totalMinor);
      break;
  }
  return out;
}

// RECEIPT debits cash or bank, PAYMENT credits it, the rest are journals.
export const voucherTypeOf = (d: Pick<PostableDocument, 'type'>) =>
  d.type === 'COUNTER_SALE' || d.type === 'CREDIT_RECEIPT' ? ('RECEIPT' as const) : d.type === 'COUNTER_RETURN' || d.type === 'SUPPLIER_PAYMENT' ? ('PAYMENT' as const) : ('JOURNAL' as const);

// The pharmacy part of the day-end journal, from the documents not yet posted one by one.
export function pharmacyDayEnd(docs: PostableDocument[]) {
  const sum = (type: PostableDocument['type'], field: 'totalMinor' | 'taxMinor') => docs.filter((d) => d.type === type).reduce((s, d) => s + d[field], 0);
  return {
    counter: { salesMinor: sum('COUNTER_SALE', 'totalMinor'), salesTaxMinor: sum('COUNTER_SALE', 'taxMinor'), returnsMinor: sum('COUNTER_RETURN', 'totalMinor'), returnsTaxMinor: sum('COUNTER_RETURN', 'taxMinor') },
    pharmacyPurchasesMinor: sum('PURCHASE', 'totalMinor'),
    pharmacyPurchaseTaxMinor: sum('PURCHASE', 'taxMinor'),
    pharmacyCreditsMinor: sum('SUPPLIER_CREDIT', 'totalMinor'),
    stockLossMinor: sum('STOCK_WRITE_OFF', 'totalMinor'),
  };
}
