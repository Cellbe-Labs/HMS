import { subscribe, type PharmacySupplierPaymentMadeEvent } from '../../../common/events.ts';
import type { AuthedContext } from '../../../common/request-context.ts';
import type { Db } from '../../../database/client.ts';
import { postDocument } from '../accounts.pharmacy.service.ts';
import { ensureChart } from '../accounts.service.ts';

// A supplier payment recorded by pharmacy is posted at once as its own voucher (payables against
// cash or bank), inside pharmacy's transaction. Posting is idempotent on the payment id.
export async function postSupplierPayment(ctx: AuthedContext, event: PharmacySupplierPaymentMadeEvent, tx: Db) {
  if (event.amountMinor <= 0) return;
  await ensureChart(ctx, tx);
  await postDocument(
    ctx,
    { type: 'SUPPLIER_PAYMENT', id: event.paymentId, number: event.paymentNumber, day: event.paidOn, totalMinor: event.amountMinor, taxMinor: 0, mode: event.mode },
    tx,
  );
}

// Called once at startup from app.ts.
export function registerAccountsSupplierPayments() {
  subscribe('PharmacySupplierPaymentMade', postSupplierPayment);
}
