import { auditService } from '../../audit/index.ts';
import { env } from '../../config/env.ts';
import { businessRule, notFound } from '../../common/errors.ts';
import { assertVersion, staleRecord } from '../../common/optimistic-lock.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { prisma, type Db } from '../../database/client.ts';
import type { BillingBill, BillingPaymentLink } from '../../database/generated/client.ts';
import { usersService } from '../auth/index.ts';
import { billingService, billOrThrow } from './billing.service.ts';
import type { CancelPaymentLinkInput, CreatePaymentLinkInput, MarkPaymentLinkPaidInput } from './billing.schemas.ts';
import { paymentLinksRepository as repo } from './payment-links.repository.ts';

// Online payment links for what a patient still owes on a final bill (decision 0021).
// PAYMENT_GATEWAY_ENABLED is off by default: the link is kept as "not sent" (provider 'none',
// no URL) and staff mark it paid by hand once the money is seen, which records a normal receipt.
// A real gateway is a driver behind `gateway.createLink`; none is written yet, so with the switch
// on, creating a link says so instead of pretending to send one.

const stamp = (ctx: AuthedContext) => ({ createdBy: ctx.user.id, updatedBy: ctx.user.id });
const scope = (ctx: AuthedContext) => ({ hospitalId: ctx.user.hospitalId, branchId: ctx.user.branchId });
const rupees = (minor: number) => `₹${(minor / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const DAY_MS = 24 * 60 * 60 * 1000;
export const NOT_SENT_REASON = 'Online payment is switched off (PAYMENT_GATEWAY_ENABLED). Share the amount with the patient and mark the link paid when the money arrives.';

type Names = Map<string, string>;

// What the patient still owes: total less the payer's share, credit notes and money received.
export const patientDue = (bill: Pick<BillingBill, 'status' | 'totalMinor' | 'payerShareMinor' | 'creditedMinor' | 'paidMinor'>) =>
  bill.status === 'FINAL' ? Math.max(0, bill.totalMinor - bill.payerShareMinor - bill.creditedMinor - bill.paidMinor) : 0;

// A CREATED link past its expiry reads as EXPIRED; nothing has to run to flip it.
const statusOf = (link: BillingPaymentLink, now = new Date()) => (link.status === 'CREATED' && link.expiresAt <= now ? 'EXPIRED' : link.status);

function toLink(link: BillingPaymentLink, names: Names) {
  const who = (id: string | null) => (id ? { id, name: names.get(id) ?? null } : null);
  return {
    id: link.id,
    billId: link.billId,
    amountMinor: link.amountMinor,
    status: statusOf(link),
    expiresAt: link.expiresAt,
    provider: link.provider,
    url: link.url,
    notSentReason: link.notSentReason,
    paidAt: link.paidAt,
    paymentId: link.paymentId,
    gatewayPaymentRef: link.gatewayPaymentRef,
    cancelledAt: link.cancelledAt,
    cancelledBy: who(link.cancelledBy),
    createdAt: link.createdAt,
    createdBy: who(link.createdBy),
    version: link.version,
  };
}

async function linkOrThrow(ctx: AuthedContext, id: string, db: Db) {
  const link = await repo.findLink(ctx.user.branchId, id, db);
  if (!link) throw notFound('Payment link');
  return link;
}

async function present(ctx: AuthedContext, link: BillingPaymentLink) {
  return toLink(link, await usersService.names(ctx, [link.createdBy, link.cancelledBy]));
}

// The gateway driver. Only 'none' exists: it keeps the link as not sent.
const gateway = {
  createLink(): { provider: string; providerRef: string | null; url: string | null; notSentReason: string | null } {
    if (env.PAYMENT_GATEWAY_ENABLED) {
      throw businessRule('PAYMENT_GATEWAY_NOT_SET_UP', 'Online payment is switched on, but no payment gateway is set up yet. Ask your administrator.');
    }
    return { provider: 'none', providerRef: null, url: null, notSentReason: NOT_SENT_REASON };
  },
};

export const paymentLinksService = {
  gatewayEnabled: () => env.PAYMENT_GATEWAY_ENABLED,

  async listForBill(ctx: AuthedContext, billId: string) {
    const bill = await billOrThrow(ctx, billId);
    const links = await repo.listForBill(ctx.user.branchId, bill.id);
    const names = await usersService.names(ctx, links.flatMap((l) => [l.createdBy, l.cancelledBy]));
    await auditService.record(ctx, { action: 'read', entity: 'bill', entityId: bill.id, patientId: bill.patientId, summary: `Viewed payment links of ${bill.billNumber ?? 'a draft bill'}` });
    return { data: links.map((l) => toLink(l, names)), gatewayEnabled: env.PAYMENT_GATEWAY_ENABLED };
  },

  // For the patient's balance on a final bill. One open link per bill at a time.
  async createLink(ctx: AuthedContext, billId: string, input: CreatePaymentLinkInput) {
    return prisma.$transaction(async (tx) => {
      const bill = await billOrThrow(ctx, billId, tx);
      if (bill.status !== 'FINAL') throw businessRule('BILL_NOT_FINAL', 'Finalise the bill before sending a payment link.');
      const due = patientDue(bill);
      if (due <= 0) throw businessRule('NOTHING_DUE', 'Nothing is due from the patient on this bill.');
      const amountMinor = input.amountMinor ?? due;
      if (amountMinor > due) throw businessRule('AMOUNT_OVER_BALANCE', `The patient owes ${rupees(due)} on ${bill.billNumber}.`);
      const now = new Date();
      if (await repo.findOpenForBill(ctx.user.branchId, bill.id, now, tx)) throw businessRule('LINK_ALREADY_OPEN', 'This bill already has an open payment link. Cancel it first.');
      const sent = gateway.createLink();
      const link = await repo.createLink(
        { ...scope(ctx), ...stamp(ctx), billId: bill.id, patientId: bill.patientId, amountMinor, expiresAt: new Date(now.getTime() + input.expiresInDays * DAY_MS), ...sent },
        tx,
      );
      await auditService.record(
        ctx,
        { action: 'create', entity: 'payment_link', entityId: link.id, patientId: bill.patientId, summary: `Made a payment link for ${rupees(amountMinor)} on ${bill.billNumber}${sent.provider === 'none' ? ' (not sent: gateway off)' : ''}` },
        tx,
      );
      return present(ctx, link);
    });
  },

  async cancelLink(ctx: AuthedContext, id: string, input: CancelPaymentLinkInput) {
    return prisma.$transaction(async (tx) => {
      const link = await linkOrThrow(ctx, id, tx);
      assertVersion('payment link', link, input.version);
      if (link.status !== 'CREATED') throw businessRule('LINK_CLOSED', `This link is already ${link.status.toLowerCase()}.`);
      if (!(await repo.closeLink(id, input.version, { status: 'CANCELLED', cancelledAt: new Date(), cancelledBy: ctx.user.id, updatedBy: ctx.user.id }, tx))) throw staleRecord('payment link');
      await auditService.record(ctx, { action: 'update', entity: 'payment_link', entityId: id, patientId: link.patientId, summary: `Cancelled the payment link for ${rupees(link.amountMinor)}` }, tx);
      return present(ctx, (await repo.findLink(ctx.user.branchId, id, tx))!);
    });
  },

  // Staff saw the money arrive: records a normal payment on the bill and closes the link, in one
  // transaction, so the link is never paid without a receipt or twice.
  async markPaid(ctx: AuthedContext, id: string, input: MarkPaymentLinkPaidInput) {
    return prisma.$transaction(async (tx) => {
      const link = await linkOrThrow(ctx, id, tx);
      assertVersion('payment link', link, input.version);
      const status = statusOf(link);
      if (status !== 'CREATED') throw businessRule('LINK_CLOSED', status === 'EXPIRED' ? 'This link has expired. Make a new one, or take the payment at the desk.' : `This link is ${status.toLowerCase()} and cannot be paid.`);
      const bill = await billOrThrow(ctx, link.billId, tx);
      const due = patientDue(bill);
      if (link.amountMinor > due) throw businessRule('AMOUNT_OVER_BALANCE', `The patient now owes ${rupees(due)} on ${bill.billNumber}, less than this link. Cancel it and make a new one.`);
      const payment = await billingService.recordPayment(
        ctx,
        { patientId: link.patientId, billId: link.billId, kind: 'PAYMENT', mode: input.mode, amountMinor: link.amountMinor, reference: input.reference, note: 'Paid by payment link' },
        tx,
      );
      const paidAt = new Date();
      if (!(await repo.closeLink(id, input.version, { status: 'PAID', paidAt, paymentId: payment.id, gatewayPaymentRef: input.reference, updatedBy: ctx.user.id }, tx))) throw staleRecord('payment link');
      await auditService.record(
        ctx,
        { action: 'update', entity: 'payment_link', entityId: id, patientId: link.patientId, summary: `Marked the payment link for ${rupees(link.amountMinor)} on ${bill.billNumber} paid by hand (${payment.receiptNumber})` },
        tx,
      );
      return present(ctx, { ...link, status: 'PAID', paidAt, paymentId: payment.id, gatewayPaymentRef: input.reference, version: link.version + 1 });
    });
  },
};
