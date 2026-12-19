import { subscribe, type InsuranceClaimSettledEvent } from '../../../common/events.ts';
import type { AuthedContext } from '../../../common/request-context.ts';
import type { Db } from '../../../database/client.ts';
import { billingRepository } from '../billing.repository.ts';
import { billingService } from '../billing.service.ts';

// The payer's settlement is money received on the claimed bill: the amount paid plus the TDS the
// payer deducted on the hospital's behalf. Capped at what is still due, since the patient may
// have paid part already. Runs inside insurance's settlement transaction, so a failure here
// undoes the settlement.
export async function recordClaimSettlement(ctx: AuthedContext, event: InsuranceClaimSettledEvent, tx: Db) {
  const bill = await billingRepository.findBill(ctx.user.branchId, event.billId, tx);
  if (!bill || bill.status !== 'FINAL') return;
  const due = bill.totalMinor - bill.creditedMinor - bill.paidMinor;
  const amountMinor = Math.min(event.settledMinor + event.tdsMinor, due);
  if (amountMinor <= 0) return;
  const tds = event.tdsMinor > 0 ? `, TDS ${(event.tdsMinor / 100).toFixed(2)}` : '';
  await billingService.recordPayment(
    ctx,
    {
      patientId: bill.patientId,
      billId: bill.id,
      kind: 'PAYMENT',
      mode: 'BANK_TRANSFER',
      amountMinor,
      reference: (event.settlementReference ?? event.claimNumber).slice(0, 60),
      note: `Insurance claim ${event.claimNumber} settled by ${event.payerName}${tds}`.slice(0, 300),
    },
    tx,
  );
}

// Called once at startup from app.ts.
export function registerBillingClaimSettled() {
  subscribe('InsuranceClaimSettled', recordClaimSettlement);
}
