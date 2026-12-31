import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeCtx } from '../../test/context.ts';
import { mockDbModule } from '../../test/mock-db.ts';

vi.mock('../../database/client.ts', () => mockDbModule());
vi.mock('../../audit/index.ts', () => ({ auditService: { record: vi.fn() }, diffChanges: vi.fn(() => null) }));
vi.mock('../settings/index.ts', () => ({
  settingsService: { getHospitalSummary: vi.fn(async () => ({ name: 'City & Care Hospital', timezone: 'Asia/Kolkata' })), nextId: vi.fn(async () => 'JV-2026-000001') },
}));
vi.mock('../auth/index.ts', () => ({ usersService: { names: vi.fn(async () => new Map()) } }));
vi.mock('../billing/index.ts', () => ({ billingService: { collections: vi.fn(), revenueLines: vi.fn(), creditNoteTotals: vi.fn(async () => []) } }));
vi.mock('../pharmacy/index.ts', () => ({
  pharmacyService: {
    postingDocuments: vi.fn(async () => []),
  },
}));
vi.mock('../inventory/index.ts', () => ({ inventoryService: { supplierTotals: vi.fn(async () => ({ purchasesMinor: 0, returnsMinor: 0 })) } }));
vi.mock('./accounts.repository.ts', () => ({
  accountsRepository: {
    lock: vi.fn(),
    countGroups: vi.fn(async () => 6),
    groups: vi.fn(async () => []),
    chart: vi.fn(async () => []),
    createGroup: vi.fn(),
    createLedger: vi.fn(),
    findGroup: vi.fn(),
    findGroupByCode: vi.fn(),
    findLedger: vi.fn(),
    findLedgerByCode: vi.fn(),
    ledgersByIds: vi.fn(),
    systemLedgers: vi.fn(),
    voucherNumbers: vi.fn(async () => []),
    createVoucher: vi.fn(),
    findVoucher: vi.fn(),
    markReversed: vi.fn(async () => true),
    findDayEnd: vi.fn(),
    postedRefs: vi.fn(async () => new Set<string>()),
    createPostings: vi.fn(),
    deletePostings: vi.fn(),
  },
}));

const { accountsRepository: repo } = await import('./accounts.repository.ts');
const { billingService } = await import('../billing/index.ts');
const { auditService } = await import('../../audit/index.ts');
const { pharmacyService } = await import('../pharmacy/index.ts');
const { inventoryService } = await import('../inventory/index.ts');
const { documentEntries } = await import('./accounts.documents.ts');
const { accountsService, assertBalanced, dayEndEntries, incomeLedgerFor, tallyXml, DEFAULT_GROUPS, SYSTEM_LEDGERS } = await import('./accounts.service.ts');

const ctx = makeCtx(['accounts.read', 'accounts.vouchers.manage', 'accounts.post']);
const NOW = new Date('2026-12-06T06:00:00Z');
const CASH = '00000000-0000-7000-8000-00000000c001';
const RENT = '00000000-0000-7000-8000-00000000c002';
const ledgerIds = Object.fromEntries(Object.keys(SYSTEM_LEDGERS).map((k) => [k, `ledger-${k}`])) as Record<keyof typeof SYSTEM_LEDGERS, string>;

function voucherRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'v-1',
    voucherNumber: 'JV-2026-000001',
    type: 'JOURNAL',
    voucherDate: new Date('2026-12-05T00:00:00Z'),
    narration: 'Rent',
    totalMinor: 10000,
    status: 'POSTED',
    source: 'MANUAL',
    dayEndDate: null,
    reversalOfId: null,
    reversedById: null,
    reversedAt: null,
    reverseReason: null,
    version: 1,
    createdAt: NOW,
    createdBy: null,
    lines: [
      { id: 'l-1', ledgerId: RENT, debitMinor: 10000, creditMinor: 0, note: null, ledger: { code: 'RENT', name: 'Rent' } },
      { id: 'l-2', ledgerId: CASH, debitMinor: 0, creditMinor: 10000, note: null, ledger: { code: 'CASH', name: 'Cash' } },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.mocked(repo.createVoucher).mockImplementation(async (data, lines) => voucherRow({ ...data, lines: lines.map((l, i) => ({ id: `l-${i}`, ...l, ledger: { code: 'X', name: 'X' } })) }) as never);
  vi.mocked(repo.systemLedgers).mockResolvedValue(Object.entries(ledgerIds).map(([systemKey, id]) => ({ id, systemKey })) as never);
});

describe('assertBalanced', () => {
  it('returns the total when debits equal credits', () => {
    expect(assertBalanced([{ debitMinor: 500, creditMinor: 0 }, { debitMinor: 0, creditMinor: 500 }])).toBe(500);
  });

  it('refuses unequal debits and credits', () => {
    expect(() => assertBalanced([{ debitMinor: 500, creditMinor: 0 }, { debitMinor: 0, creditMinor: 400 }])).toThrow(expect.objectContaining({ code: 'UNBALANCED_VOUCHER' }));
  });

  it('refuses a line with both a debit and a credit', () => {
    expect(() => assertBalanced([{ debitMinor: 500, creditMinor: 500 }, { debitMinor: 0, creditMinor: 0 }])).toThrow(expect.objectContaining({ code: 'INVALID_LINE' }));
  });
});

describe('createVoucher', () => {
  const input = {
    type: 'PAYMENT' as const,
    voucherDate: '2026-12-05',
    narration: 'December rent',
    lines: [
      { ledgerId: RENT, debitMinor: 10000, creditMinor: 0, note: null },
      { ledgerId: CASH, debitMinor: 0, creditMinor: 10000, note: null },
    ],
  };

  it('posts a balanced payment with a JV number, audited', async () => {
    vi.mocked(repo.ledgersByIds).mockResolvedValue([
      { id: RENT, isActive: true, cashOrBank: false, name: 'Rent' },
      { id: CASH, isActive: true, cashOrBank: true, name: 'Cash' },
    ] as never);
    const v = await accountsService.createVoucher(ctx, input);
    expect(v.voucherNumber).toBe('JV-2026-000001');
    expect(vi.mocked(repo.createVoucher).mock.calls[0]![0]).toMatchObject({ totalMinor: 10000, type: 'PAYMENT', source: 'MANUAL' });
    expect(auditService.record).toHaveBeenCalledWith(ctx, expect.objectContaining({ entity: 'account_voucher', action: 'create' }), expect.anything());
  });

  it('refuses a payment that does not credit cash or bank', async () => {
    vi.mocked(repo.ledgersByIds).mockResolvedValue([
      { id: RENT, isActive: true, cashOrBank: false, name: 'Rent' },
      { id: CASH, isActive: true, cashOrBank: false, name: 'Suspense' },
    ] as never);
    await expect(accountsService.createVoucher(ctx, input)).rejects.toMatchObject({ code: 'VOUCHER_TYPE_RULE' });
    expect(repo.createVoucher).not.toHaveBeenCalled();
  });

  it('refuses a voucher dated after today', async () => {
    await expect(accountsService.createVoucher(ctx, { ...input, voucherDate: '2026-12-07' })).rejects.toMatchObject({ code: 'DATE_IN_FUTURE' });
  });
});

describe('reverseVoucher', () => {
  it('posts the lines swapped and marks the original reversed', async () => {
    vi.mocked(repo.findVoucher).mockResolvedValue(voucherRow() as never);
    await accountsService.reverseVoucher(ctx, 'v-1', { version: 1, reason: 'Wrong ledger' });
    const lines = vi.mocked(repo.createVoucher).mock.calls[0]![1];
    expect(lines.map((l) => [l.ledgerId, l.debitMinor, l.creditMinor])).toEqual([
      [RENT, 0, 10000],
      [CASH, 10000, 0],
    ]);
    expect(vi.mocked(repo.createVoucher).mock.calls[0]![0]).toMatchObject({ source: 'REVERSAL', reversalOfId: 'v-1', voucherDate: new Date('2026-12-06T00:00:00Z') });
    expect(repo.markReversed).toHaveBeenCalledWith('v-1', 1, expect.objectContaining({ reverseReason: 'Wrong ledger' }), expect.anything());
  });

  it('refuses to reverse twice', async () => {
    vi.mocked(repo.findVoucher).mockResolvedValue(voucherRow({ status: 'REVERSED' }) as never);
    await expect(accountsService.reverseVoucher(ctx, 'v-1', { version: 1, reason: 'Again' })).rejects.toMatchObject({ code: 'VOUCHER_REVERSED' });
  });
});

describe('day-end posting', () => {
  it('builds a balanced journal: bills to receivables, income and GST; money to cash and bank', () => {
    const lines = dayEndEntries(ledgerIds, {
      revenue: [
        { category: 'CONSULTATION', totalMinor: 50000 },
        { category: 'PHARMACY', totalMinor: 11800, taxMinor: 1800 },
      ],
      byMode: [
        { mode: 'CASH', netMinor: 40000 },
        { mode: 'UPI', netMinor: 10000 },
        { mode: 'ADVANCE', netMinor: 5000 },
      ],
    });
    const by = Object.fromEntries(lines.map((l) => [l.ledgerId, l.debitMinor - l.creditMinor]));
    expect(by).toEqual({
      [ledgerIds.PATIENT_RECEIVABLES]: 11800,
      [ledgerIds.OPD_INCOME]: -50000,
      [ledgerIds.PHARMACY_INCOME]: -10000,
      [ledgerIds.GST_OUTPUT]: -1800,
      [ledgerIds.CASH]: 40000,
      [ledgerIds.BANK]: 10000,
    });
    expect(assertBalanced(lines)).toBe(61800);
  });

  it('takes credit notes off income, GST and receivables by the bill source', () => {
    const lines = dayEndEntries(ledgerIds, {
      revenue: [],
      byMode: [],
      creditNotes: [
        { source: 'IPD', amountMinor: 20000, taxMinor: 0 },
        { source: 'PHARMACY', amountMinor: 1180, taxMinor: 180 },
      ],
    });
    const by = Object.fromEntries(lines.map((l) => [l.ledgerId, l.debitMinor - l.creditMinor]));
    expect(by).toEqual({ [ledgerIds.IPD_INCOME]: 20000, [ledgerIds.PHARMACY_INCOME]: 1000, [ledgerIds.GST_OUTPUT]: 180, [ledgerIds.PATIENT_RECEIVABLES]: -21180 });
  });

  it('posts walk-in counter sales to cash, pharmacy income and GST, net of returns', () => {
    const lines = dayEndEntries(ledgerIds, { revenue: [], byMode: [], counter: { salesMinor: 11800, salesTaxMinor: 1800, returnsMinor: 1180, returnsTaxMinor: 180 } });
    const by = Object.fromEntries(lines.map((l) => [l.ledgerId, l.debitMinor - l.creditMinor]));
    expect(by).toEqual({ [ledgerIds.CASH]: 10620, [ledgerIds.PHARMACY_INCOME]: -9000, [ledgerIds.GST_OUTPUT]: -1620 });
  });

  it('posts goods received as purchases owed to suppliers, less returns and credits', () => {
    const lines = dayEndEntries(ledgerIds, { revenue: [], byMode: [], purchases: { pharmacyMinor: 50000, pharmacyCreditsMinor: 5000, storeMinor: 20000, storeReturnsMinor: 0 } });
    const by = Object.fromEntries(lines.map((l) => [l.ledgerId, l.debitMinor - l.creditMinor]));
    expect(by).toEqual({ [ledgerIds.PHARMACY_PURCHASES]: 45000, [ledgerIds.STORE_PURCHASES]: 20000, [ledgerIds.SUPPLIERS_PAYABLE]: -65000 });
    expect(assertBalanced(lines)).toBe(65000);
  });

  it('posts each pharmacy document against the right ledgers, balanced', () => {
    const by = (d: Parameters<typeof documentEntries>[1]) => Object.fromEntries(documentEntries(ledgerIds, d).map((l) => [l.ledgerId, l.debitMinor - l.creditMinor]));
    const base = { id: 'x', number: 'N-1', day: '2026-12-05', taxMinor: 0 };
    expect(by({ ...base, type: 'PURCHASE', totalMinor: 11800, taxMinor: 1800 })).toEqual({ [ledgerIds.PHARMACY_PURCHASES]: 10000, [ledgerIds.GST_INPUT]: 1800, [ledgerIds.SUPPLIERS_PAYABLE]: -11800 });
    expect(by({ ...base, type: 'SUPPLIER_CREDIT', totalMinor: 5000 })).toEqual({ [ledgerIds.SUPPLIERS_PAYABLE]: 5000, [ledgerIds.PHARMACY_PURCHASES]: -5000 });
    expect(by({ ...base, type: 'STOCK_WRITE_OFF', totalMinor: 700 })).toEqual({ [ledgerIds.STOCK_LOSS]: 700, [ledgerIds.PHARMACY_PURCHASES]: -700 });
    expect(by({ ...base, type: 'SUPPLIER_PAYMENT', totalMinor: 9000, mode: 'UPI' })).toEqual({ [ledgerIds.SUPPLIERS_PAYABLE]: 9000, [ledgerIds.BANK]: -9000 });
    expect(by({ ...base, type: 'SUPPLIER_PAYMENT', totalMinor: 9000, mode: 'CASH' })).toEqual({ [ledgerIds.SUPPLIERS_PAYABLE]: 9000, [ledgerIds.CASH]: -9000 });
    expect(by({ ...base, type: 'COUNTER_SALE', totalMinor: 1180, taxMinor: 180 })).toEqual({ [ledgerIds.CASH]: 1180, [ledgerIds.PHARMACY_INCOME]: -1000, [ledgerIds.GST_OUTPUT]: -180 });
    expect(by({ ...base, type: 'CREDIT_SALE', totalMinor: 1180, taxMinor: 180 })).toEqual({ [ledgerIds.PHARMACY_RECEIVABLES]: 1180, [ledgerIds.PHARMACY_INCOME]: -1000, [ledgerIds.GST_OUTPUT]: -180 });
    expect(by({ ...base, type: 'CREDIT_RECEIPT', totalMinor: 500, mode: 'UPI' })).toEqual({ [ledgerIds.BANK]: 500, [ledgerIds.PHARMACY_RECEIVABLES]: -500 });
    expect(by({ ...base, type: 'CREDIT_RECEIPT', totalMinor: 500, mode: 'CASH' })).toEqual({ [ledgerIds.CASH]: 500, [ledgerIds.PHARMACY_RECEIVABLES]: -500 });
    expect(by({ ...base, type: 'COUNTER_RETURN', totalMinor: 1180, taxMinor: 180 })).toEqual({ [ledgerIds.CASH]: -1180, [ledgerIds.PHARMACY_INCOME]: 1000, [ledgerIds.GST_OUTPUT]: 180 });
  });

  it('keeps the day-end balanced with input GST and stock loss', () => {
    const lines = dayEndEntries(ledgerIds, { revenue: [], byMode: [], purchases: { pharmacyMinor: 11800, pharmacyCreditsMinor: 0, pharmacyTaxMinor: 1800, stockLossMinor: 300, storeMinor: 0, storeReturnsMinor: 0 } });
    expect(assertBalanced(lines)).toBe(11800);
  });

  it('maps the bill heads to income ledgers', () => {
    expect(['PHARMACY', 'INJECTION_IV', 'CONSUMABLE', 'IMPLANT', 'BLOOD', 'DIET', 'ICU', 'LAB_TEST', 'CONSULTATION', 'MISC'].map(incomeLedgerFor)).toEqual([
      'PHARMACY_INCOME',
      'PHARMACY_INCOME',
      'CONSUMABLES_INCOME',
      'IMPLANTS_INCOME',
      'BLOOD_INCOME',
      'DIET_INCOME',
      'IPD_INCOME',
      'LAB_INCOME',
      'OPD_INCOME',
      'OPD_INCOME',
    ]);
    for (const l of Object.values(SYSTEM_LEDGERS)) expect(DEFAULT_GROUPS.map((g) => g.code)).toContain(l.group);
  });

  it('adds system ledgers missing from an older chart, renaming a clashing code', async () => {
    const old = Object.entries(ledgerIds).filter(([k]) => !['CONSUMABLES_INCOME', 'IMPLANTS_INCOME', 'BLOOD_INCOME', 'DIET_INCOME', 'PHARMACY_PURCHASES', 'STORE_PURCHASES', 'GST_INPUT', 'STOCK_LOSS', 'PHARMACY_RECEIVABLES'].includes(k));
    vi.mocked(repo.systemLedgers).mockResolvedValue(old.map(([systemKey, id]) => ({ id, systemKey })) as never);
    vi.mocked(repo.groups).mockResolvedValue(DEFAULT_GROUPS.filter((g) => g.code !== 'PURCHASES').map((g) => ({ id: `g-${g.code}`, code: g.code })));
    vi.mocked(repo.findLedgerByCode).mockImplementation(async (_b, code) => (code === 'DIET-INC' ? ({ id: 'own' } as never) : null));
    vi.mocked(repo.createGroup).mockResolvedValue({ id: 'g-new' } as never);
    await accountsService.chart(ctx);
    expect(vi.mocked(repo.createGroup).mock.calls.map((c) => c[0].code)).toEqual(['PURCHASES']);
    const made = vi.mocked(repo.createLedger).mock.calls.map((c) => [c[0].systemKey, c[0].code, c[0].groupId]);
    expect(made).toEqual([
      ['PHARMACY_RECEIVABLES', 'PHARM-RECV', 'g-CUR-ASSETS'],
      ['CONSUMABLES_INCOME', 'CONS-INC', 'g-INCOME'],
      ['IMPLANTS_INCOME', 'IMPL-INC', 'g-INCOME'],
      ['BLOOD_INCOME', 'BLOOD-INC', 'g-INCOME'],
      ['DIET_INCOME', 'DIET-INC-SYS', 'g-INCOME'],
      ['PHARMACY_PURCHASES', 'PHARM-PUR', 'g-new'],
      ['STORE_PURCHASES', 'STORE-PUR', 'g-new'],
      ['GST_INPUT', 'GST-IN', 'g-DUTIES'],
      ['STOCK_LOSS', 'STOCK-LOSS', 'g-EXPENSES'],
    ]);
  });

  it('day-end reads credit notes, counter sales and goods received for the day', async () => {
    vi.mocked(billingService.collections).mockResolvedValue({ date: '2026-12-05', byMode: [], receivedMinor: 0, refundedMinor: 0, netMinor: 0 });
    vi.mocked(billingService.revenueLines).mockResolvedValue([]);
    vi.mocked(pharmacyService.postingDocuments).mockResolvedValueOnce([{ type: 'COUNTER_SALE', id: 'd1', number: 'SAL-1', day: '2026-12-05', at: '', totalMinor: 5000, taxMinor: 0 }]);
    vi.mocked(inventoryService.supplierTotals).mockResolvedValueOnce({ purchasesMinor: 30000, returnsMinor: 0 });
    vi.mocked(repo.findDayEnd).mockResolvedValue(null);
    vi.mocked(repo.ledgersByIds).mockResolvedValue([]);
    const p = await accountsService.dayEndPreview(ctx, '2026-12-05');
    expect(p).toMatchObject({ counterSalesMinor: 5000, purchasesMinor: 30000, creditedMinor: 0 });
    expect(p.lines).toHaveLength(4);
    expect(inventoryService.supplierTotals).toHaveBeenCalledWith(ctx, { start: new Date('2026-12-04T18:30:00Z'), end: new Date('2026-12-05T18:30:00Z') });
  });

  it('leaves out pharmacy documents already posted one by one', async () => {
    vi.mocked(billingService.collections).mockResolvedValue({ date: '2026-12-05', byMode: [], receivedMinor: 0, refundedMinor: 0, netMinor: 0 });
    vi.mocked(billingService.revenueLines).mockResolvedValue([]);
    vi.mocked(pharmacyService.postingDocuments).mockResolvedValueOnce([
      { type: 'COUNTER_SALE', id: 'd1', number: 'SAL-1', day: '2026-12-05', at: '', totalMinor: 5000, taxMinor: 0 },
      { type: 'PURCHASE', id: 'd2', number: 'GRN-1', day: '2026-12-05', at: '', totalMinor: 11800, taxMinor: 1800 },
    ]);
    vi.mocked(repo.postedRefs).mockResolvedValueOnce(new Set(['PHARMACY_COUNTER_SALE:d1']));
    vi.mocked(repo.findDayEnd).mockResolvedValue(null);
    vi.mocked(repo.ledgersByIds).mockResolvedValue([]);
    const p = await accountsService.dayEndPreview(ctx, '2026-12-05');
    expect(p.counterSalesMinor).toBe(0);
    expect(p.purchasesMinor).toBe(11800);
    // purchases 10000 + GST input 1800 against suppliers payable 11800
    expect(p.lines).toHaveLength(3);
  });

  it('posts the day once', async () => {
    vi.mocked(billingService.collections).mockResolvedValue({ date: '2026-12-05', byMode: [{ mode: 'CASH', receivedMinor: 50000, refundedMinor: 0, netMinor: 50000, count: 1 }], receivedMinor: 50000, refundedMinor: 0, netMinor: 50000 });
    vi.mocked(billingService.revenueLines).mockResolvedValue([{ billId: 'b', serviceId: null, code: 'C', name: 'C', category: 'CONSULTATION', quantity: 1, totalMinor: 50000, taxMinor: 0 }]);
    vi.mocked(repo.findDayEnd).mockResolvedValue(null);
    await accountsService.postDayEnd(ctx, '2026-12-05');
    expect(vi.mocked(repo.createVoucher).mock.calls[0]![0]).toMatchObject({ source: 'DAY_END', type: 'JOURNAL', totalMinor: 50000, dayEndDate: new Date('2026-12-05T00:00:00Z') });
    expect(repo.lock).toHaveBeenCalledWith(expect.stringContaining('day-end'), expect.anything());

    vi.mocked(repo.findDayEnd).mockResolvedValue(voucherRow({ source: 'DAY_END' }) as never);
    await expect(accountsService.postDayEnd(ctx, '2026-12-05')).rejects.toMatchObject({ code: 'DAY_END_POSTED' });
  });

  it('refuses today, which is not over', async () => {
    await expect(accountsService.postDayEnd(ctx, '2026-12-06')).rejects.toMatchObject({ code: 'DAY_NOT_OVER' });
  });
});

describe('tallyXml', () => {
  it('writes vouchers with Tally signs and escaped text', () => {
    const out = tallyXml([voucherRow({ narration: 'Rent <Dec> & co' }) as never], 'City & Care');
    expect(out).toContain('<SVCURRENTCOMPANY>City &amp; Care</SVCURRENTCOMPANY>');
    expect(out).toContain('<DATE>20261205</DATE>');
    expect(out).toContain('<NARRATION>Rent &lt;Dec&gt; &amp; co</NARRATION>');
    expect(out).toContain('<AMOUNT>-100.00</AMOUNT>');
    expect(out).toContain('<AMOUNT>100.00</AMOUNT>');
  });
});
