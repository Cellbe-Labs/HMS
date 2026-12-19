import { subscribe, type BillingBillCancelledEvent } from '../../../common/events.ts';
import { businessRule } from '../../../common/errors.ts';
import type { AuthedContext } from '../../../common/request-context.ts';
import type { Db } from '../../../database/client.ts';
import { insuranceRepository } from '../insurance.repository.ts';

// A bill under a live claim (not rejected) cannot be cancelled: the insurer would be asked to pay
// a bill that no longer exists. Runs inside billing's cancelling transaction, so refusing here
// stops the cancel.
export async function refuseCancelOfClaimedBill(_ctx: AuthedContext, event: BillingBillCancelledEvent, tx: Db) {
  const claim = await insuranceRepository.findLiveClaimForBill(event.billId, tx);
  if (claim) throw businessRule('BILL_UNDER_CLAIM', `This bill is claimed on ${claim.claimNumber}. Close the claim with the insurer before cancelling the bill.`);
}

// Called once at startup from app.ts.
export function registerInsuranceBillCancelled() {
  subscribe('BillingBillCancelled', refuseCancelOfClaimedBill);
}
