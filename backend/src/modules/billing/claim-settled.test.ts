import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeCtx } from '../../test/context.ts';
import { mockDbModule } from '../../test/mock-db.ts';

vi.mock('../../database/client.ts', () => mockDbModule());
vi.mock('./billing.repository.ts', () => ({ billingRepository: { findBill: vi.fn() } }));
vi.mock('./billing.service.ts', () => ({ billingService: { recordPayment: vi.fn() } }));

const { recordClaimSettlement } = await import('./events/claim-settled.ts');
const { billingRepository: repo } = await import('./billing.repository.ts');
const { billingService } = await import('./billing.service.ts');

const ctx = makeCtx(['insurance.claims.settle']);
const tx = {} as never;
const event = {
  name: 'InsuranceClaimSettled' as const,
  claimId: 'claim-1',
  claimNumber: 'CLM-0001',
  billId: 'bill-1',
  patientId: 'patient-1',
  payerName: 'Star TPA',
  claimedMinor: 90_000_00,
  settledMinor: 80_000_00,
  tdsMinor: 5_000_00,
  disallowedMinor: 5_000_00,
  settledOn: '2026-10-30',
  settlementReference: 'UTR123',
  branchId: 'b',
  hospitalId: 'h',
};
const bill = (o: Record<string, unknown> = {}) => ({ id: 'bill-1', patientId: 'patient-1', status: 'FINAL', totalMinor: 100_000_00, creditedMinor: 0, paidMinor: 0, ...o });

beforeEach(() => vi.clearAllMocks());

describe('an insurance claim settled', () => {
  it('records the payer\'s money and TDS as a payment on the claimed bill, in the same transaction', async () => {
    vi.mocked(repo.findBill).mockResolvedValueOnce(bill() as never);
    await recordClaimSettlement(ctx, event, tx);
    expect(billingService.recordPayment).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ patientId: 'patient-1', billId: 'bill-1', kind: 'PAYMENT', mode: 'BANK_TRANSFER', amountMinor: 85_000_00, reference: 'UTR123' }),
      tx,
    );
  });

  it('never takes more than is still due, and skips a bill already paid or not final', async () => {
    vi.mocked(repo.findBill).mockResolvedValueOnce(bill({ paidMinor: 30_000_00 }) as never);
    await recordClaimSettlement(ctx, event, tx);
    expect(billingService.recordPayment).toHaveBeenLastCalledWith(ctx, expect.objectContaining({ amountMinor: 70_000_00 }), tx);

    vi.mocked(repo.findBill).mockResolvedValueOnce(bill({ paidMinor: 100_000_00 }) as never);
    await recordClaimSettlement(ctx, event, tx);
    vi.mocked(repo.findBill).mockResolvedValueOnce(bill({ status: 'CANCELLED' }) as never);
    await recordClaimSettlement(ctx, event, tx);
    expect(billingService.recordPayment).toHaveBeenCalledTimes(1);
  });
});
