import { auditService } from '../../audit/index.ts';
import { businessRule, forbidden, notFound } from '../../common/errors.ts';
import { assertVersion, staleRecord } from '../../common/optimistic-lock.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { prisma } from '../../database/client.ts';
import type { BillingRefundRequest } from '../../database/generated/client.ts';
import { usersService } from '../auth/index.ts';
import { patientsService } from '../patients/index.ts';
import { billingRepository } from './billing.repository.ts';
import { billingService } from './billing.service.ts';
import type { CreateRefundRequestInput, RejectRefundRequestInput } from './billing.schemas.ts';
import { refundRequestsRepository as repo } from './refund-requests.repository.ts';

const rupees = (minor: number) => `₹${(minor / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const stamp = (ctx: AuthedContext) => ({ createdBy: ctx.user.id, updatedBy: ctx.user.id });
const QUEUE_LIMIT = 100;

type Names = Map<string, string>;

async function requestOrThrow(ctx: AuthedContext, id: string) {
  const row = await repo.find(ctx.user.branchId, id);
  if (!row) throw notFound('Refund request');
  return row;
}

function present(row: BillingRefundRequest, patient: { id: string; mrn: string; fullName: string } | undefined, billNumber: string | null, names: Names) {
  const who = (id: string | null) => (id ? { id, name: names.get(id) ?? null } : null);
  return {
    id: row.id,
    status: row.status,
    patient: patient ? { id: patient.id, mrn: patient.mrn, fullName: patient.fullName } : { id: row.patientId, mrn: '', fullName: 'Unknown patient' },
    billId: row.billId,
    billNumber,
    mode: row.mode,
    amountMinor: row.amountMinor,
    reason: row.reason,
    requestedBy: who(row.createdBy),
    requestedAt: row.createdAt,
    approvedBy: who(row.approvedBy),
    approvedAt: row.approvedAt,
    paymentId: row.paymentId,
    version: row.version,
  };
}

// A refund is asked for by one person and approved by another, then paid out. The request only
// records the ask; money moves when it is paid (the normal refund receipt).
export const refundRequestsService = {
  async create(ctx: AuthedContext, input: CreateRefundRequestInput) {
    const patient = await patientsService.brief(ctx, input.patientId);
    const bill = input.billId ? await billingRepository.findBill(ctx.user.branchId, input.billId) : null;
    if (input.billId && !bill) throw notFound('Bill');
    if (bill && bill.patientId !== patient.id) throw businessRule('INVALID_PAYMENT', 'This bill belongs to another patient.');
    if (bill && bill.status !== 'FINAL') throw businessRule('BILL_NOT_FINAL', 'Only a final bill can be refunded.');
    if (input.mode === 'ADVANCE' && !bill) throw businessRule('INVALID_PAYMENT', 'A refund from the deposit is paid in cash, card, UPI or bank transfer.');
    const open = await repo.openAmountFor(ctx.user.branchId, bill?.id ?? null, patient.id);
    const available = bill ? bill.paidMinor : await billingRepository.depositBalance(ctx.user.branchId, patient.id);
    if (input.amountMinor + open > available) {
      throw businessRule('AMOUNT_OVER_BALANCE', `${bill ? `Only ${rupees(available)} has been paid on ${bill.billNumber}` : `The deposit holds ${rupees(available)}`}${open > 0 ? `, and ${rupees(open)} is already waiting to be refunded` : ''}.`);
    }
    const row = await prisma.$transaction(async (tx) => {
      const created = await repo.create(
        { hospitalId: ctx.user.hospitalId, branchId: ctx.user.branchId, ...stamp(ctx), patientId: patient.id, billId: bill?.id ?? null, mode: input.mode, amountMinor: input.amountMinor, reason: input.reason, reference: input.reference },
        tx,
      );
      await auditService.record(ctx, { action: 'create', entity: 'refund_request', entityId: created.id, patientId: patient.id, summary: `Asked for a refund of ${rupees(input.amountMinor)} for ${patient.fullName} (${patient.mrn})${bill ? ` on ${bill.billNumber}` : ' from the deposit'}` }, tx);
      return created;
    });
    return present(row, patient, bill?.billNumber ?? null, new Map([[ctx.user.id, ctx.user.name]]));
  },

  async approve(ctx: AuthedContext, id: string, expected: number) {
    return prisma.$transaction(async (tx) => {
      const row = await requestOrThrow(ctx, id);
      assertVersion('refund request', row, expected);
      if (row.status !== 'REQUESTED') throw businessRule('REFUND_NOT_PENDING', `This refund request is already ${row.status.toLowerCase()}.`);
      if (row.createdBy === ctx.user.id) throw businessRule('SAME_PERSON_APPROVE', 'You asked for this refund. Someone else must approve it.');
      const approvedAt = new Date();
      if (!(await repo.move(id, 'REQUESTED', expected, { status: 'APPROVED', approvedBy: ctx.user.id, approvedAt, updatedBy: ctx.user.id }, tx))) throw staleRecord('refund request');
      await auditService.record(ctx, { action: 'update', entity: 'refund_request', entityId: id, patientId: row.patientId, summary: `Approved a refund of ${rupees(row.amountMinor)}` }, tx);
      return this.present(ctx, { ...row, status: 'APPROVED', approvedBy: ctx.user.id, approvedAt, version: row.version + 1 });
    });
  },

  async reject(ctx: AuthedContext, id: string, input: RejectRefundRequestInput) {
    return prisma.$transaction(async (tx) => {
      const row = await requestOrThrow(ctx, id);
      assertVersion('refund request', row, input.version);
      if (row.status !== 'REQUESTED' && row.status !== 'APPROVED') throw businessRule('REFUND_NOT_PENDING', `This refund request is already ${row.status.toLowerCase()}.`);
      const rejectedAt = new Date();
      if (!(await repo.move(id, row.status, input.version, { status: 'REJECTED', rejectedBy: ctx.user.id, rejectedAt, rejectReason: input.reason, updatedBy: ctx.user.id }, tx))) throw staleRecord('refund request');
      await auditService.record(ctx, { action: 'update', entity: 'refund_request', entityId: id, patientId: row.patientId, summary: `Rejected a refund of ${rupees(row.amountMinor)}: ${input.reason}` }, tx);
      return this.present(ctx, { ...row, status: 'REJECTED', version: row.version + 1 });
    });
  },

  // Pays an approved refund: makes the refund receipt, in the same transaction.
  async pay(ctx: AuthedContext, id: string, expected: number) {
    if (!ctx.user.permissions.has('billing.refunds.create')) throw forbidden('Only someone allowed to give refunds can pay one out.');
    return prisma.$transaction(async (tx) => {
      const row = await requestOrThrow(ctx, id);
      assertVersion('refund request', row, expected);
      if (row.status !== 'APPROVED') throw businessRule('REFUND_NOT_APPROVED', row.status === 'REQUESTED' ? 'This refund has not been approved yet.' : `This refund request is already ${row.status.toLowerCase()}.`);
      const payment = await billingService.recordPayment(
        ctx,
        { patientId: row.patientId, billId: row.billId, kind: 'REFUND', mode: row.mode, amountMinor: row.amountMinor, reference: row.reference, note: row.reason },
        tx,
      );
      const paidAt = new Date();
      if (!(await repo.move(id, 'APPROVED', expected, { status: 'PAID', paidBy: ctx.user.id, paidAt, paymentId: payment.id, updatedBy: ctx.user.id }, tx))) throw staleRecord('refund request');
      await auditService.record(ctx, { action: 'update', entity: 'refund_request', entityId: id, patientId: row.patientId, summary: `Paid out the approved refund of ${rupees(row.amountMinor)} (${payment.receiptNumber})` }, tx);
      return { ...(await this.present(ctx, { ...row, status: 'PAID', paymentId: payment.id, paidAt, version: row.version + 1 })), receiptNumber: payment.receiptNumber };
    });
  },

  async present(ctx: AuthedContext, row: BillingRefundRequest) {
    const [patients, names, bill] = await Promise.all([
      patientsService.briefs(ctx, [row.patientId]),
      usersService.names(ctx, [row.createdBy, row.approvedBy].filter((v): v is string => Boolean(v))),
      row.billId ? billingRepository.findBill(ctx.user.branchId, row.billId) : null,
    ]);
    return present(row, patients.get(row.patientId), bill?.billNumber ?? null, names);
  },

  // What waits for an approver: refund requests (with billing.refunds.approve) and discounted
  // drafts (with billing.discount.approve). Each list only for someone allowed to act on it.
  async approvals(ctx: AuthedContext) {
    const canRefunds = ctx.user.permissions.has('billing.refunds.approve');
    const canDiscounts = ctx.user.permissions.has('billing.discount.approve');
    const [requests, drafts] = await Promise.all([canRefunds ? repo.listRequested(ctx.user.branchId, QUEUE_LIMIT) : [], canDiscounts ? repo.discountedDrafts(ctx.user.branchId, QUEUE_LIMIT) : []]);
    const patientIds = [...requests.map((r) => r.patientId), ...drafts.map((b) => b.patientId)];
    const userIds = [...requests.flatMap((r) => [r.createdBy, r.approvedBy]), ...drafts.map((b) => b.createdBy)].filter((v): v is string => Boolean(v));
    const billIds = requests.map((r) => r.billId).filter((v): v is string => Boolean(v));
    const [patients, names, bills] = await Promise.all([
      patientsService.briefs(ctx, patientIds),
      usersService.names(ctx, userIds),
      Promise.all(billIds.map((b) => billingRepository.findBill(ctx.user.branchId, b))),
    ]);
    const billNumbers = new Map(bills.filter((b): b is NonNullable<typeof b> => Boolean(b)).map((b) => [b.id, b.billNumber]));
    return {
      refunds: requests.map((r) => present(r, patients.get(r.patientId), r.billId ? (billNumbers.get(r.billId) ?? null) : null, names)),
      discounts: drafts.map((b) => ({
        id: b.id,
        patient: patients.get(b.patientId) ? { id: b.patientId, mrn: patients.get(b.patientId)!.mrn, fullName: patients.get(b.patientId)!.fullName } : { id: b.patientId, mrn: '', fullName: 'Unknown patient' },
        subtotalMinor: b.subtotalMinor,
        discountMinor: b.discountMinor,
        totalMinor: b.totalMinor,
        discountReason: b.discountReason,
        requestedBy: b.createdBy ? { id: b.createdBy, name: names.get(b.createdBy) ?? null } : null,
        requestedAt: b.createdAt,
        version: b.version,
      })),
    };
  },
};
