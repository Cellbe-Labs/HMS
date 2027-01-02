import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeCtx } from '../../test/context.ts';
import { mockDbModule } from '../../test/mock-db.ts';

vi.mock('../../database/client.ts', () => mockDbModule());
vi.mock('../../audit/index.ts', () => ({ auditService: { record: vi.fn() } }));
vi.mock('../auth/index.ts', () => ({ usersService: { names: vi.fn(async () => new Map()) } }));
vi.mock('../patients/index.ts', () => ({
  patientsService: {
    brief: vi.fn(async (_c: unknown, id: string) => ({ id, mrn: 'MRN-1', fullName: 'Asha Rao' })),
    briefs: vi.fn(async () => new Map([['patient-1', { id: 'patient-1', mrn: 'MRN-1', fullName: 'Asha Rao' }]])),
  },
}));
vi.mock('./billing.service.ts', () => ({ billingService: { recordPayment: vi.fn(async () => ({ id: 'pay-1', receiptNumber: 'RCPT-1' })) } }));
vi.mock('./billing.repository.ts', () => ({ billingRepository: { findBill: vi.fn(), depositBalance: vi.fn(async () => 0) } }));
vi.mock('./refund-requests.repository.ts', () => ({
  refundRequestsRepository: {
    create: vi.fn(async (data: Record<string, unknown>) => ({ id: 'rr-1', status: 'REQUESTED', version: 1, approvedBy: null, approvedAt: null, ...data, createdAt: new Date() })),
    find: vi.fn(),
    move: vi.fn(async () => true),
    openAmountFor: vi.fn(async () => 0),
    listRequested: vi.fn(async () => []),
    discountedDrafts: vi.fn(async () => []),
  },
}));

const { refundRequestsService } = await import('./refund-requests.service.ts');
const { refundRequestsRepository: repo } = await import('./refund-requests.repository.ts');
const { billingRepository } = await import('./billing.repository.ts');
const { billingService } = await import('./billing.service.ts');

const A = '00000000-0000-7000-8000-0000000000a1';
const B = '00000000-0000-7000-8000-0000000000b2';
const cashier = makeCtx(['billing.payments.record'], { id: A });
const supervisor = makeCtx(['billing.refunds.approve', 'billing.refunds.create', 'billing.discount.approve'], { id: B });

const finalBill = { id: 'bill-1', patientId: 'patient-1', status: 'FINAL', billNumber: 'BILL-1', paidMinor: 10000 };
const row = (o: Record<string, unknown> = {}) => ({ id: 'rr-1', patientId: 'patient-1', billId: 'bill-1', mode: 'CASH', amountMinor: 5000, reason: 'Overcharged', reference: null, status: 'REQUESTED', createdBy: A, approvedBy: null, approvedAt: null, paymentId: null, version: 1, createdAt: new Date(), ...o });

beforeEach(() => vi.clearAllMocks());

describe('refund requests', () => {
  it('records the ask without moving money', async () => {
    vi.mocked(billingRepository.findBill).mockResolvedValue(finalBill as never);
    const made = await refundRequestsService.create(cashier, { patientId: 'patient-1', billId: 'bill-1', mode: 'CASH', amountMinor: 5000, reason: 'Overcharged', reference: null });
    expect(made.status).toBe('REQUESTED');
    expect(billingService.recordPayment).not.toHaveBeenCalled();
  });

  it('will not ask for more than was paid, counting requests already waiting', async () => {
    vi.mocked(billingRepository.findBill).mockResolvedValue(finalBill as never);
    vi.mocked(repo.openAmountFor).mockResolvedValue(8000);
    await expect(refundRequestsService.create(cashier, { patientId: 'patient-1', billId: 'bill-1', mode: 'CASH', amountMinor: 5000, reason: 'Overcharged', reference: null })).rejects.toMatchObject({ code: 'AMOUNT_OVER_BALANCE' });
  });

  it('refuses approval by the person who asked', async () => {
    vi.mocked(repo.find).mockResolvedValue(row() as never);
    await expect(refundRequestsService.approve(makeCtx(['billing.refunds.approve'], { id: A }), 'rr-1', 1)).rejects.toMatchObject({ code: 'SAME_PERSON_APPROVE' });
    expect(repo.move).not.toHaveBeenCalled();
  });

  it('lets a different approver approve, then pays out as a refund receipt', async () => {
    vi.mocked(repo.find).mockResolvedValue(row() as never);
    const approved = await refundRequestsService.approve(supervisor, 'rr-1', 1);
    expect(approved.status).toBe('APPROVED');
    vi.mocked(repo.find).mockResolvedValue(row({ status: 'APPROVED', approvedBy: B, version: 2 }) as never);
    const paid = await refundRequestsService.pay(supervisor, 'rr-1', 2);
    expect(paid.status).toBe('PAID');
    expect(billingService.recordPayment).toHaveBeenCalledWith(supervisor, expect.objectContaining({ kind: 'REFUND', amountMinor: 5000, billId: 'bill-1' }), expect.anything());
  });

  it('will not pay a request that is not approved', async () => {
    vi.mocked(repo.find).mockResolvedValue(row() as never);
    await expect(refundRequestsService.pay(supervisor, 'rr-1', 1)).rejects.toMatchObject({ code: 'REFUND_NOT_APPROVED' });
  });

  it('will not pay without the refund permission', async () => {
    await expect(refundRequestsService.pay(makeCtx(['billing.refunds.approve'], { id: B }), 'rr-1', 2)).rejects.toMatchObject({ status: 403 });
  });

  it('lists only what the caller may act on', async () => {
    const none = await refundRequestsService.approvals(makeCtx(['billing.refunds.approve']));
    expect(none.discounts).toEqual([]);
    expect(repo.discountedDrafts).not.toHaveBeenCalled();
  });
});
