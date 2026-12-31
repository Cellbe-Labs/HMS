import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeCtx } from '../../test/context.ts';
import { mockDbModule } from '../../test/mock-db.ts';

vi.mock('../../database/client.ts', () => mockDbModule());
vi.mock('../../audit/index.ts', () => ({ auditService: { record: vi.fn() } }));
vi.mock('../auth/index.ts', () => ({ usersService: { names: vi.fn(async () => new Map()) } }));
vi.mock('../patients/index.ts', () => ({
  patientsService: {
    brief: vi.fn(async (_c: unknown, id: string) => ({ id, fullName: 'Patient Name' })),
    briefs: vi.fn(async () => new Map([['p-1', { id: 'p-1', fullName: 'Patient Name' }]])),
  },
}));
vi.mock('./pharmacy.repository.ts', () => ({ pharmacyRepository: {} }));

const held = { id: 'h-1', label: '2 items', patientId: 'p-1', draft: { items: [{ medicineId: 'm-1', medicineName: 'X', quantity: 2 }] }, expiresAt: new Date('2027-01-01T10:00:00Z'), createdAt: new Date('2027-01-01T00:00:00Z') };
vi.mock('./pharmacy.counter.repository.ts', () => ({
  counterRepository: {
    findSettings: vi.fn(),
    createHeld: vi.fn(async () => held),
    listHeld: vi.fn(async () => [held]),
    deleteHeld: vi.fn(),
    deleteExpiredHeld: vi.fn(async () => undefined),
    createPayments: vi.fn(async () => undefined),
  },
}));

const { assertDiscountAllowed, settlePayments, savePayments, counterService, HELD_SALE_HOURS } = await import('./pharmacy.counter.service.ts');
const { counterRepository: counter } = await import('./pharmacy.counter.repository.ts');
const tx = {} as never;

const cashier = makeCtx(['pharmacy.dispense', 'pharmacy.discount.apply']);
const manager = makeCtx(['pharmacy.dispense', 'pharmacy.discount.apply', 'pharmacy.discount.override']);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(counter.findSettings).mockResolvedValue({ maxDiscountPercent: 10, invoiceTerms: null, version: 1 } as never);
});

describe('settlePayments', () => {
  it('takes the whole amount in cash when no payment is sent', () => {
    expect(settlePayments(10_000, [], null)).toEqual({ rows: [{ mode: 'CASH', amountMinor: 10_000, reference: null }], tenderedMinor: 10_000, changeMinor: 0 });
  });

  it('gives change when more cash is handed over than is due', () => {
    const r = settlePayments(9_950, [], 10_000);
    expect(r.tenderedMinor).toBe(10_000);
    expect(r.changeMinor).toBe(50);
  });

  it('refuses cash short of what is due in cash', () => {
    expect(() => settlePayments(10_000, [{ mode: 'CASH', amountMinor: 10_000, reference: null }], 9_000)).toThrow(/less than/);
  });

  it('accepts a split that adds up, and counts only the cash part for change', () => {
    const r = settlePayments(10_000, [{ mode: 'UPI', amountMinor: 6_000, reference: 'T1' }, { mode: 'CASH', amountMinor: 4_000, reference: null }], 5_000);
    expect(r.rows).toHaveLength(2);
    expect(r.changeMinor).toBe(1_000);
  });

  it('refuses payments that do not add up (PAYMENT_MISMATCH)', () => {
    expect(() => settlePayments(10_000, [{ mode: 'UPI', amountMinor: 9_000, reference: null }], null)).toThrowError(expect.objectContaining({ code: 'PAYMENT_MISMATCH' }));
  });

  it('has no tendered cash or change when nothing is paid in cash', () => {
    const r = settlePayments(5_000, [{ mode: 'CARD', amountMinor: 5_000, reference: null }], null);
    expect(r).toMatchObject({ tenderedMinor: null, changeMinor: 0 });
  });

  it('needs nothing for a zero total', () => {
    expect(settlePayments(0, [], null).rows).toEqual([]);
  });
});

describe('assertDiscountAllowed', () => {
  const d = (discountMinor: number, reason: string | null = 'Staff') => ({ discountMinor, subtotalMinor: 10_000, reason });

  it('does nothing when there is no discount', async () => {
    expect(await assertDiscountAllowed(makeCtx([]), d(0), tx)).toBe(false);
  });

  it('needs pharmacy.discount.apply', async () => {
    await expect(assertDiscountAllowed(makeCtx(['pharmacy.dispense']), d(500), tx)).rejects.toMatchObject({ status: 403 });
  });

  it('needs a reason', async () => {
    await expect(assertDiscountAllowed(cashier, d(500, null), tx)).rejects.toMatchObject({ code: 'DISCOUNT_REASON_REQUIRED' });
  });

  it('allows up to the limit and exactly at it', async () => {
    expect(await assertDiscountAllowed(cashier, d(1_000), tx)).toBe(false);
  });

  it('refuses above the limit without override, allows it with, and says so', async () => {
    await expect(assertDiscountAllowed(cashier, d(1_001), tx)).rejects.toMatchObject({ code: 'DISCOUNT_OVER_LIMIT' });
    expect(await assertDiscountAllowed(manager, d(1_001), tx)).toBe(true);
  });

  it('uses the default limit until settings are saved', async () => {
    vi.mocked(counter.findSettings).mockResolvedValue(null);
    await expect(assertDiscountAllowed(cashier, d(1_500), tx)).rejects.toMatchObject({ code: 'DISCOUNT_OVER_LIMIT' });
  });
});

describe('savePayments', () => {
  it('writes one row per payment with the sale and the user', async () => {
    await savePayments(cashier, 'sale-1', [{ mode: 'UPI', amountMinor: 100, reference: 'R' }], tx);
    expect(counter.createPayments).toHaveBeenCalledWith([expect.objectContaining({ saleId: 'sale-1', mode: 'UPI', amountMinor: 100, reference: 'R', createdBy: cashier.user.id })], tx);
  });
});

describe('held sales', () => {
  it('keeps a sale for 24 hours and returns what was keyed in', async () => {
    const before = Date.now();
    await counterService.holdSale(cashier, { label: 'x', patientId: null, draft: held.draft as never });
    const data = vi.mocked(counter.createHeld).mock.calls[0]![0] as { expiresAt: Date; userId: string };
    expect(data.userId).toBe(cashier.user.id);
    expect(data.expiresAt.getTime() - before).toBeGreaterThanOrEqual(HELD_SALE_HOURS * 3_600_000 - 1000);
  });

  it('lists the user\'s own held sales after clearing expired ones, with the patient name', async () => {
    const rows = await counterService.listHeldSales(cashier);
    expect(counter.deleteExpiredHeld).toHaveBeenCalled();
    expect(counter.listHeld).toHaveBeenCalledWith(cashier.user.branchId, cashier.user.id, expect.any(Date));
    expect(rows[0]).toMatchObject({ id: 'h-1', patientName: 'Patient Name' });
  });

  it('deletes only the user\'s own, and says not found for any other', async () => {
    vi.mocked(counter.deleteHeld).mockResolvedValueOnce(false);
    await expect(counterService.deleteHeldSale(cashier, 'h-9')).rejects.toMatchObject({ status: 404 });
    vi.mocked(counter.deleteHeld).mockResolvedValueOnce(true);
    await expect(counterService.deleteHeldSale(cashier, 'h-1')).resolves.toBeUndefined();
  });
});
