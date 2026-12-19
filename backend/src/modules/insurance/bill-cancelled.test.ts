import { describe, expect, it, vi } from 'vitest';
import { makeCtx } from '../../test/context.ts';
import { mockDbModule } from '../../test/mock-db.ts';

vi.mock('../../database/client.ts', () => mockDbModule());
vi.mock('./insurance.repository.ts', () => ({ insuranceRepository: { findLiveClaimForBill: vi.fn() } }));

const { refuseCancelOfClaimedBill } = await import('./events/bill-cancelled.ts');
const { insuranceRepository: repo } = await import('./insurance.repository.ts');

const ctx = makeCtx(['billing.bills.cancel']);
const event = { name: 'BillingBillCancelled' as const, billId: 'bill-1', source: 'IPD' as const, patientId: 'patient-1', branchId: 'b', hospitalId: 'h' };

describe('cancelling a bill that is claimed', () => {
  it('refuses while a claim on it is live, and allows it once the claim is rejected (or there is none)', async () => {
    vi.mocked(repo.findLiveClaimForBill).mockResolvedValueOnce({ claimNumber: 'CLM-0001' } as never);
    await expect(refuseCancelOfClaimedBill(ctx, event as never, {} as never)).rejects.toMatchObject({ code: 'BILL_UNDER_CLAIM' });
    vi.mocked(repo.findLiveClaimForBill).mockResolvedValueOnce(null);
    await expect(refuseCancelOfClaimedBill(ctx, event as never, {} as never)).resolves.toBeUndefined();
  });
});
