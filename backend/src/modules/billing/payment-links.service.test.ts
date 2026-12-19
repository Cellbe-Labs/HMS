import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeCtx } from '../../test/context.ts';
import { mockDbModule, tx } from '../../test/mock-db.ts';

const env = vi.hoisted(() => ({ PAYMENT_GATEWAY_ENABLED: false }));
vi.mock('../../config/env.ts', () => ({ env }));
vi.mock('../../database/client.ts', () => mockDbModule());
vi.mock('../../audit/index.ts', () => ({ auditService: { record: vi.fn() } }));
vi.mock('../auth/index.ts', () => ({ usersService: { names: vi.fn(async () => new Map()) } }));
vi.mock('./payment-links.repository.ts', () => ({
  paymentLinksRepository: { listForBill: vi.fn(), findLink: vi.fn(), findOpenForBill: vi.fn(async () => null), createLink: vi.fn(async (data: object) => ({ id: 'link-1', version: 1, status: 'CREATED', ...data })), closeLink: vi.fn(async () => true) },
}));
vi.mock('./billing.service.ts', () => ({
  billOrThrow: vi.fn(),
  billingService: { recordPayment: vi.fn(async () => ({ id: 'pay-1', receiptNumber: 'RCP-1' })) },
}));

const { paymentLinksService } = await import('./payment-links.service.ts');
const billing = await import('./billing.service.ts');
const { paymentLinksRepository: repo } = await import('./payment-links.repository.ts');
const { auditService } = await import('../../audit/index.ts');
const ctx = makeCtx(['billing.payment_links.manage']);

const bill = { id: 'bill-1', billNumber: 'INV-1', patientId: 'patient-1', status: 'FINAL', totalMinor: 100_000, payerShareMinor: 0, creditedMinor: 0, paidMinor: 40_000 };
const link = { id: 'link-1', billId: 'bill-1', patientId: 'patient-1', amountMinor: 60_000, status: 'CREATED', expiresAt: new Date(Date.now() + 86_400_000), version: 1, createdBy: null, cancelledBy: null };

beforeEach(() => {
  vi.clearAllMocks();
  env.PAYMENT_GATEWAY_ENABLED = false;
});

describe('createLink', () => {
  it('makes a not-sent link for the patient balance when the gateway is off', async () => {
    vi.mocked(billing.billOrThrow).mockResolvedValueOnce(bill as never);
    const made = await paymentLinksService.createLink(ctx, 'bill-1', { expiresInDays: 7 });
    expect(made).toMatchObject({ amountMinor: 60_000, provider: 'none', url: null, status: 'CREATED' });
    expect(auditService.record).toHaveBeenCalled();
  });

  it('cannot ask for more than is due', async () => {
    vi.mocked(billing.billOrThrow).mockResolvedValueOnce(bill as never);
    await expect(paymentLinksService.createLink(ctx, 'bill-1', { amountMinor: 60_001, expiresInDays: 7 })).rejects.toMatchObject({ code: 'AMOUNT_OVER_BALANCE' });
  });

  it('refuses a draft bill, a paid bill and a second open link', async () => {
    vi.mocked(billing.billOrThrow).mockResolvedValueOnce({ ...bill, status: 'DRAFT' } as never);
    await expect(paymentLinksService.createLink(ctx, 'bill-1', { expiresInDays: 7 })).rejects.toMatchObject({ code: 'BILL_NOT_FINAL' });
    vi.mocked(billing.billOrThrow).mockResolvedValueOnce({ ...bill, paidMinor: 100_000 } as never);
    await expect(paymentLinksService.createLink(ctx, 'bill-1', { expiresInDays: 7 })).rejects.toMatchObject({ code: 'NOTHING_DUE' });
    vi.mocked(billing.billOrThrow).mockResolvedValueOnce(bill as never);
    vi.mocked(repo.findOpenForBill).mockResolvedValueOnce(link as never);
    await expect(paymentLinksService.createLink(ctx, 'bill-1', { expiresInDays: 7 })).rejects.toMatchObject({ code: 'LINK_ALREADY_OPEN' });
  });

  it('says so when the switch is on but no gateway is set up', async () => {
    env.PAYMENT_GATEWAY_ENABLED = true;
    vi.mocked(billing.billOrThrow).mockResolvedValueOnce(bill as never);
    await expect(paymentLinksService.createLink(ctx, 'bill-1', { expiresInDays: 7 })).rejects.toMatchObject({ code: 'PAYMENT_GATEWAY_NOT_SET_UP' });
    expect(repo.createLink).not.toHaveBeenCalled();
  });
});

describe('markPaid', () => {
  it('records a normal payment in the same transaction and closes the link', async () => {
    vi.mocked(repo.findLink).mockResolvedValueOnce(link as never);
    vi.mocked(billing.billOrThrow).mockResolvedValueOnce(bill as never);
    const paid = await paymentLinksService.markPaid(ctx, 'link-1', { mode: 'UPI', reference: 'UTR123', version: 1 });
    expect(billing.billingService.recordPayment).toHaveBeenCalledWith(ctx, expect.objectContaining({ billId: 'bill-1', kind: 'PAYMENT', mode: 'UPI', amountMinor: 60_000, reference: 'UTR123' }), tx);
    expect(repo.closeLink).toHaveBeenCalledWith('link-1', 1, expect.objectContaining({ status: 'PAID', paymentId: 'pay-1' }), tx);
    expect(paid).toMatchObject({ status: 'PAID', paymentId: 'pay-1' });
    expect(vi.mocked(auditService.record).mock.calls.at(-1)![2]).toBe(tx);
  });

  it('cannot take more than the patient now owes', async () => {
    vi.mocked(repo.findLink).mockResolvedValueOnce(link as never);
    vi.mocked(billing.billOrThrow).mockResolvedValueOnce({ ...bill, paidMinor: 50_000 } as never);
    await expect(paymentLinksService.markPaid(ctx, 'link-1', { mode: 'UPI', reference: null, version: 1 })).rejects.toMatchObject({ code: 'AMOUNT_OVER_BALANCE' });
    expect(billing.billingService.recordPayment).not.toHaveBeenCalled();
  });

  it('cannot pay a cancelled, paid or expired link', async () => {
    for (const closed of [{ status: 'CANCELLED' }, { status: 'PAID' }, { expiresAt: new Date(Date.now() - 1000) }]) {
      vi.mocked(repo.findLink).mockResolvedValueOnce({ ...link, ...closed } as never);
      await expect(paymentLinksService.markPaid(ctx, 'link-1', { mode: 'UPI', reference: null, version: 1 })).rejects.toMatchObject({ code: 'LINK_CLOSED' });
    }
    expect(billing.billingService.recordPayment).not.toHaveBeenCalled();
  });

  it('refuses a stale version', async () => {
    vi.mocked(repo.findLink).mockResolvedValueOnce({ ...link, version: 2 } as never);
    await expect(paymentLinksService.markPaid(ctx, 'link-1', { mode: 'UPI', reference: null, version: 1 })).rejects.toMatchObject({ code: 'STALE_RECORD' });
  });
});

describe('cancelLink', () => {
  it('cancels an open link and refuses a closed one', async () => {
    vi.mocked(repo.findLink).mockResolvedValueOnce(link as never).mockResolvedValueOnce({ ...link, status: 'CANCELLED' } as never);
    await expect(paymentLinksService.cancelLink(ctx, 'link-1', { version: 1 })).resolves.toMatchObject({ status: 'CANCELLED' });
    expect(repo.closeLink).toHaveBeenCalledWith('link-1', 1, expect.objectContaining({ status: 'CANCELLED' }), tx);
    vi.mocked(repo.findLink).mockResolvedValueOnce({ ...link, status: 'PAID' } as never);
    await expect(paymentLinksService.cancelLink(ctx, 'link-1', { version: 1 })).rejects.toMatchObject({ code: 'LINK_CLOSED' });
  });
});
