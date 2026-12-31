import { subscribe, type PharmacyCreditReceivedEvent, type PharmacyCreditSaleMadeEvent } from '../../../common/events.ts';
import type { AuthedContext } from '../../../common/request-context.ts';
import type { Db } from '../../../database/client.ts';
import { postDocument } from '../accounts.pharmacy.service.ts';
import { ensureChart } from '../accounts.service.ts';

// A sale on account is posted at once (receivable against pharmacy income and GST), and each payment
// received on it as a receipt (cash or bank against the receivable), inside pharmacy's transaction.
// Posting is idempotent on the sale id and on the payment id. Counter sales paid at the till are
// posted from the pharmacy documents list instead, which leaves credit sales out.
export async function postCreditSale(ctx: AuthedContext, event: PharmacyCreditSaleMadeEvent, tx: Db) {
  if (event.totalMinor <= 0) return;
  await ensureChart(ctx, tx);
  await postDocument(ctx, { type: 'CREDIT_SALE', id: event.saleId, number: event.saleNumber, day: event.day, totalMinor: event.totalMinor, taxMinor: event.taxMinor }, tx);
}

export async function postCreditReceipt(ctx: AuthedContext, event: PharmacyCreditReceivedEvent, tx: Db) {
  if (event.amountMinor <= 0) return;
  await ensureChart(ctx, tx);
  await postDocument(ctx, { type: 'CREDIT_RECEIPT', id: event.paymentId, number: event.saleNumber, day: event.receivedOn, totalMinor: event.amountMinor, taxMinor: 0, mode: event.mode }, tx);
}

// Called once at startup from app.ts.
export function registerAccountsPharmacyCredit() {
  subscribe('PharmacyCreditSaleMade', postCreditSale);
  subscribe('PharmacyCreditReceived', postCreditReceipt);
}
