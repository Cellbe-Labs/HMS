import { auditService } from '../../audit/index.ts';
import { staffService } from '../staff/index.ts';
import { AppError, businessRule } from '../../common/errors.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { prisma, type Db } from '../../database/client.ts';
import { bedsService } from '../beds/index.ts';
import { billingService, headTotals, payableSummary } from '../billing/index.ts';
import { ipdRepository as repo } from './ipd.repository.ts';
import type {
  CreateIpdDischargeSummaryInput,
  DischargeIpdAdmissionInput,
  FinaliseIpdBillInput, AddIpdChargeInput } from './ipd.schemas.ts';
import {
  admissionOrThrow,
  assertOpen,
  claimFailed,
  readAudit,
  rupees,
  scope,
  stamp,
  type Admission,
} from './ipd.shared.ts';
import { admissionsService } from './admissions.service.ts';

// Room charge lines as the running bill will carry them.
// SAC for inpatient services, printed against room charges.
const ROOM_SAC = '999311';
// 2027-01-02 as it is written elsewhere on a bill: 02 Jan 2027.
const billDay = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });

function roomBillLines(lines: Awaited<ReturnType<typeof bedsService.chargeableDays>>['lines']) {
  return lines.map((l) => ({
    code: `ROOM-${l.bedType}`,
    name: `Room charge, ${l.wardName} bed ${l.bedCode} (${l.from === l.to ? billDay(l.from) : `${billDay(l.from)} to ${billDay(l.to)}`})`,
    hsnSac: ROOM_SAC,
    quantity: l.days,
    unitPriceMinor: l.dailyRateMinor,
    tax:
      l.taxPercent > 0
        ? { name: `GST ${l.taxPercent}%`, rateBasisPoints: l.taxPercent * 100 }
        : null,
  }));
}

export const dischargeService = {
  // ---- Running bill -------------------------------------------------------------------------

  // What the stay costs so far: lines already on the running bill (tests, medicines ...), room
  // charges counted from the bed assignments up to now, and the deposit held. Once the bill is
  // final it shows the bill as it was finalised.
  async getRunningBill(ctx: AuthedContext, id: string) {
    const admission = await admissionOrThrow(ctx, id);
    const data = await this.billView(ctx, admission);
    await readAudit(ctx, admission, 'the running bill');
    return { data };
  },

  async billView(ctx: AuthedContext, admission: Admission, db: Db = prisma) {
    const [bill, depositBalanceMinor] = await Promise.all([
      admission.billId
        ? billingService.runningBill(ctx, admission.billId, db)
        : Promise.resolve(null),
      billingService.depositBalance(ctx, admission.patientId, db),
    ]);
    const final = bill !== null && bill.status !== 'DRAFT';
    const rooms = await bedsService.chargeableDays(
      ctx,
      admission.id,
      admission.dischargedAt ?? new Date(),
      db,
    );

    const items = (bill?.items ?? []).filter((i) => final || i.category !== 'ROOM');
    const otherItems = items.filter((i) => i.category !== 'ROOM');
    const itemsTotalMinor = otherItems.reduce((sum, i) => sum + i.totalMinor, 0);
    const roomChargesTotalMinor = final
      ? items.filter((i) => i.category === 'ROOM').reduce((sum, i) => sum + i.totalMinor, 0)
      : rooms.totalMinor;
    const totalMinor = final ? bill.totalMinor : itemsTotalMinor + roomChargesTotalMinor;
    const paidMinor = bill?.paidMinor ?? 0;
    // Before finalising, the deposit that would be used; after, what was used.
    const depositAppliedMinor = final
      ? bill.depositAppliedMinor
      : Math.min(depositBalanceMinor, totalMinor);
    const stayDueMinor = final ? bill.dueMinor : Math.max(0, totalMinor - depositAppliedMinor);
    // Walk-in lab or imaging bills and the like, left unpaid, are owed before the patient leaves.
    const otherUnpaidBills = (
      await billingService.unpaidBillsForPatient(ctx, admission.patientId, admission.billId, db)
    ).map((b) => ({
      id: b.id,
      billNumber: b.billNumber,
      source: b.source,
      note: b.note,
      dueMinor: b.dueMinor,
      createdAt: b.createdAt.toISOString(),
    }));
    const otherUnpaidMinor = otherUnpaidBills.reduce((sum, b) => sum + b.dueMinor, 0);
    // Draft walk-in bills (consultation, lab ...) not yet final: no money is due on them yet, but each
    // must be finalised, moved to the stay bill or cancelled before discharge.
    const draftBills = (
      await billingService.draftBillsForPatient(ctx, admission.patientId, admission.billId, db)
    ).map((b) => ({ id: b.id, source: b.source, note: b.note, totalMinor: b.totalMinor, createdAt: b.createdAt.toISOString() }));
    const balanceDueMinor = stayDueMinor + otherUnpaidMinor;
    // The bill by head (room, doctor, medicines ...) and who pays what. Before finalising, room
    // charges so far count under Room and the deposit that would be used counts as paid.
    const roomHeadLines = final
      ? []
      : rooms.lines.map((l) => ({
          category: 'ROOM',
          quantity: l.days,
          unitPriceMinor: l.dailyRateMinor,
          taxMinor: l.amountMinor - l.days * l.dailyRateMinor,
          totalMinor: l.amountMinor,
        }));
    const payerShareMinor = !bill
      ? 0
      : final
        ? bill.payerShareMinor
        : await billingService.payerShareEstimate(ctx, bill.id, totalMinor, db);
    const heads = headTotals([...items, ...roomHeadLines]);
    const payable = payableSummary({
      totalMinor,
      payerShareMinor,
      creditedMinor: bill?.creditedMinor ?? 0,
      depositAppliedMinor,
      paidMinor: final ? paidMinor : paidMinor + depositAppliedMinor,
    });

    return {
      admissionId: admission.id,
      patientId: admission.patientId,
      admissionVersion: admission.version,
      billId: admission.billId,
      billNumber: bill?.billNumber ?? null,
      billStatus: bill?.status ?? 'NONE',
      items: otherItems.map((i) => ({
        id: i.id,
        code: i.code,
        name: i.name,
        category: i.category,
        quantity: i.quantity,
        unitPriceMinor: i.unitPriceMinor,
        totalMinor: i.totalMinor,
      })),
      itemsTotalMinor,
      roomCharges: rooms.lines.map((l) => ({
        bedCode: l.bedCode,
        bedType: l.bedType,
        wardName: l.wardName,
        from: l.from,
        to: l.to,
        days: l.days,
        dailyRateMinor: l.dailyRateMinor,
        taxPercent: l.taxPercent,
        tariffMissing: l.tariffMissing,
        amountMinor: l.amountMinor,
      })),
      roomChargesTotalMinor,
      estimatedTotalMinor: totalMinor,
      paidMinor,
      depositBalanceMinor,
      depositAppliedMinor,
      stayBalanceDueMinor: stayDueMinor,
      otherUnpaidBills,
      otherUnpaidMinor,
      draftBills,
      draftBillsMinor: draftBills.reduce((sum, b) => sum + b.totalMinor, 0),
      balanceDueMinor,
      heads,
      payable,
    };
  },

  // Finalises the running bill with the room charges up to now and uses the deposit on it, inside
  // the caller's transaction. Returns the bill as finalised.
  async finaliseInTx(ctx: AuthedContext, admission: Admission, tx: Db) {
    let billId = admission.billId;
    if (!billId) {
      billId = await billingService.createRunningBill(
        ctx,
        { patientId: admission.patientId, note: `Inpatient stay ${admission.admissionNumber}` },
        tx,
      );
      await repo.updateAdmission(admission.id, { billId, updatedBy: ctx.user.id }, tx);
    }
    let bill = await billingService.runningBill(ctx, billId, tx);
    if (bill.status === 'CANCELLED') {
      throw businessRule(
        'BILL_CANCELLED',
        'The bill of this stay was cancelled. Ask billing to make a new one before discharge.',
      );
    }
    if (bill.status === 'DRAFT') {
      const rooms = await bedsService.chargeableDays(ctx, admission.id, new Date(), tx);
      bill = await billingService.finaliseRunningBill(ctx, billId, roomBillLines(rooms.lines), tx);
    }
    const appliedNow = await billingService.applyDeposit(ctx, billId, tx);
    if (appliedNow > 0) bill = await billingService.runningBill(ctx, billId, tx);
    return { bill, appliedNow };
  },

  // A doctor visit, nursing, procedure or other service of the service master, added to the running
  // bill by the desk while the stay is open, so it is on the final bill and not forgotten at discharge.
  async addCharge(ctx: AuthedContext, id: string, input: AddIpdChargeInput) {
    return prisma.$transaction(async (tx) => {
      const admission = await admissionOrThrow(ctx, id, tx);
      assertOpen(admission, 'Adding a charge');
      await billingService.addCharge(
        ctx,
        { patientId: admission.patientId, admissionId: admission.id, serviceId: input.serviceId, quantity: input.quantity, note: input.note?.trim() || `Stay ${admission.admissionNumber}`, source: 'IPD' },
        tx,
      );
      return { data: await this.billView(ctx, await admissionOrThrow(ctx, id, tx), tx) };
    });
  },

  // Step two of discharge: the final bill, with the deposit applied. Needs the signed summary.
  async finaliseBill(ctx: AuthedContext, id: string, input: FinaliseIpdBillInput) {
    return prisma.$transaction(async (tx) => {
      if (
        !(await repo.claimOpenAdmission(
          ctx.user.branchId,
          id,
          input.version,
          { updatedBy: ctx.user.id },
          tx,
        ))
      )
        await claimFailed(ctx, id, tx);
      const admission = await admissionOrThrow(ctx, id, tx);
      if (!admission.dischargeSummary) {
        throw businessRule(
          'DISCHARGE_SUMMARY_REQUIRED',
          'The doctor must sign the discharge summary before the final bill.',
        );
      }
      const { bill } = await this.finaliseInTx(ctx, admission, tx);
      await auditService.record(
        ctx,
        {
          action: 'update',
          entity: 'ipd_admission',
          entityId: id,
          patientId: admission.patientId,
          summary: `Final bill ${bill.billNumber} of ${rupees(bill.totalMinor)} for admission ${admission.admissionNumber}; deposit used ${rupees(bill.depositAppliedMinor)}, balance ${rupees(bill.dueMinor)}`,
        },
        tx,
      );
      return { data: await this.billView(ctx, await admissionOrThrow(ctx, id, tx), tx) };
    });
  },

  // ---- Discharge summary and discharge ------------------------------------------------------

  async saveDischargeSummary(
    ctx: AuthedContext,
    admissionId: string,
    input: CreateIpdDischargeSummaryInput,
  ) {
    const admission = await admissionOrThrow(ctx, admissionId);
    assertOpen(admission, 'Changing the discharge summary');
    // The summary is a doctor's sign-off: only an active doctor's login can sign it.
    if (!(await staffService.isDoctorLogin(ctx, ctx.user.id))) {
      throw businessRule('DOCTOR_MUST_SIGN', 'Only the treating doctor can sign the discharge summary. Ask the doctor to sign in and sign it.');
    }

    // Medicines and follow-up cannot be left blank: the patient goes home with them.
    const medicines = input.noMedicinesNeeded
      ? 'No medicines needed'
      : (input.medicinesAdvice?.trim() ?? '');
    if (!medicines) {
      throw businessRule('DISCHARGE_MEDICINES_REQUIRED', 'Enter the medicines to continue, or confirm that no medicines are needed, before signing the summary.');
    }
    if (!input.followUpAdvice?.trim()) {
      throw businessRule('DISCHARGE_FOLLOWUP_REQUIRED', 'Enter the follow-up advice before signing the summary.');
    }

    return prisma.$transaction(async (tx) => {
      const summary = await repo.upsertDischargeSummary(
        {
          ...scope(ctx),
          ...stamp(ctx),
          admissionId,
          finalDiagnosis: input.finalDiagnosis,
          treatmentGiven: input.treatmentGiven,
          conditionAtDischarge: input.conditionAtDischarge,
          followUpAdvice: input.followUpAdvice ?? null,
          medicinesAdvice: medicines,
          signedBy: ctx.user.id,
          signedByName: ctx.user.name,
          signedAt: new Date(),
        },
        tx,
      );
      await auditService.record(
        ctx,
        {
          action: admission.dischargeSummary ? 'update' : 'create',
          entity: 'ipd_discharge_summary',
          entityId: summary.id,
          patientId: admission.patientId,
          summary: `Signed the discharge summary of admission ${admission.admissionNumber}`,
        },
        tx,
      );
      return {
        data: {
          id: summary.id,
          admissionId: summary.admissionId,
          finalDiagnosis: summary.finalDiagnosis,
          treatmentGiven: summary.treatmentGiven,
          conditionAtDischarge: summary.conditionAtDischarge,
          followUpAdvice: summary.followUpAdvice,
          medicinesAdvice: summary.medicinesAdvice,
          signedBy: summary.signedBy,
          signedByName: summary.signedByName,
          signedAt: summary.signedAt.toISOString(),
        },
      };
    });
  },

  // Discharge order: signed summary, final bill, deposit applied, clearance. All in one
  // transaction on the version the user loaded, so two clicks cannot discharge twice. A balance
  // still unpaid needs a reason from someone with ipd.discharge.clear (the route requires it).
  // Clearance releases the bed to cleaning.
  async discharge(ctx: AuthedContext, id: string, input: DischargeIpdAdmissionInput) {
    return prisma.$transaction(async (tx) => {
      if (
        !(await repo.claimOpenAdmission(
          ctx.user.branchId,
          id,
          input.version,
          { updatedBy: ctx.user.id },
          tx,
        ))
      )
        await claimFailed(ctx, id, tx);
      const admission = await admissionOrThrow(ctx, id, tx);

      if (!admission.dischargeSummary) {
        throw businessRule(
          'DISCHARGE_SUMMARY_REQUIRED',
          'The doctor must sign the discharge summary before the patient is discharged.',
        );
      }

      const drafts = await billingService.draftBillsForPatient(ctx, admission.patientId, admission.billId, tx);
      if (drafts.length > 0) {
        throw new AppError(
          422,
          'DRAFT_BILLS_OPEN',
          `${drafts.length} draft bill${drafts.length === 1 ? '' : 's'} of this patient (${rupees(drafts.reduce((sum, b) => sum + b.totalMinor, 0))}) not finished. Finalise or cancel each before discharge.`,
          { draftBills: drafts.map((b) => ({ id: b.id, totalMinor: b.totalMinor, note: b.note })) },
        );
      }

      const { bill } = await this.finaliseInTx(ctx, admission, tx);
      const reason = input.unpaidReason?.trim() || null;
      // Other final bills of the patient (walk-in lab or imaging ...) count as well as the stay bill.
      const otherBills = await billingService.unpaidBillsForPatient(ctx, admission.patientId, bill.id, tx);
      const totalDueMinor = bill.dueMinor + otherBills.reduce((sum, b) => sum + b.dueMinor, 0);
      if (totalDueMinor > 0 && !reason) {
        const owed = [
          ...(bill.dueMinor > 0 ? [`${rupees(bill.dueMinor)} on ${bill.billNumber}`] : []),
          ...otherBills.map((b) => `${rupees(b.dueMinor)} on ${b.billNumber}`),
        ].join(', ');
        throw new AppError(
          422,
          'UNPAID_BALANCE',
          `${rupees(totalDueMinor)} is still unpaid (${owed}). Take the payment at billing, or record why the patient is cleared anyway.`,
          {
            billId: bill.id,
            billNumber: bill.billNumber,
            dueMinor: totalDueMinor,
            otherBills: otherBills.map((b) => ({ id: b.id, billNumber: b.billNumber, dueMinor: b.dueMinor })),
          },
        );
      }

      const dischargedAt = new Date();
      const disposition = input.disposition ?? 'NORMAL';
      const referralTo = disposition === 'REFERRED_OUT' ? (input.referralTo ?? null) : null;
      const dispositionNote = input.dispositionNote ?? null;
      await bedsService.release(
        ctx,
        {
          bedId: admission.bedId,
          admissionId: admission.id,
          patientId: admission.patientId,
          releasedAt: dischargedAt,
        },
        tx,
      );
      await repo.updateAdmission(
        id,
        {
          status: 'DISCHARGED',
          dischargedAt,
          dischargedBy: ctx.user.id,
          dischargeReason: totalDueMinor > 0 ? reason : null,
          dischargeDisposition: disposition,
          referralTo,
          dispositionNote,
          updatedBy: ctx.user.id,
        },
        tx,
      );

      await auditService.record(
        ctx,
        {
          action: 'update',
          entity: 'ipd_admission',
          entityId: id,
          patientId: admission.patientId,
          summary:
            totalDueMinor > 0
              ? `Discharged admission ${admission.admissionNumber} (${disposition}) with ${rupees(totalDueMinor)} unpaid (${[
                  ...(bill.dueMinor > 0 ? [bill.billNumber] : []),
                  ...otherBills.map((b) => b.billNumber),
                ].join(', ')}): ${reason}`
              : `Discharged admission ${admission.admissionNumber} (${disposition}); ${bill.billNumber} paid in full`,
          changes: { status: { from: 'ADMITTED', to: 'DISCHARGED' } },
        },
        tx,
      );

      return { data: await admissionsService.detail(ctx, await admissionOrThrow(ctx, id, tx)) };
    });
  },

  // On PatientsDeceased (emergency or mortuary recorded the death), inside that transaction: the
  // open stay is closed as died, the bed goes to cleaning, and the running bill is finalised with
  // the room charges and deposit so billing can settle it with the family. A bill that cannot be
  // finalised here (cancelled, discount waiting for approval) is left as it is and the reason is
  // written on the admission; the death is never blocked by billing. Returns the admission id.
  async closeOnDeath(ctx: AuthedContext, patientId: string, diedAt: Date, tx: Db) {
    const open = await repo.findOpenAdmissionForPatient(ctx.user.branchId, patientId, tx);
    if (!open) return null;
    if (
      !(await repo.claimOpenAdmission(
        ctx.user.branchId,
        open.id,
        open.version,
        { updatedBy: ctx.user.id },
        tx,
      ))
    )
      await claimFailed(ctx, open.id, tx);
    const admission = await admissionOrThrow(ctx, open.id, tx);

    let billNote: string;
    try {
      const { bill } = await this.finaliseInTx(ctx, admission, tx);
      billNote =
        bill.dueMinor > 0
          ? `${rupees(bill.dueMinor)} unpaid on ${bill.billNumber}`
          : `${bill.billNumber} paid in full`;
    } catch (error) {
      if (!(error instanceof AppError) || error.status >= 500) throw error;
      billNote = `bill not finalised: ${error.message}`;
    }

    const dischargedAt = new Date();
    await bedsService.release(
      ctx,
      { bedId: admission.bedId, admissionId: admission.id, patientId, releasedAt: dischargedAt },
      tx,
    );
    const reason = `Died ${diedAt.toISOString()}; ${billNote}`.slice(0, 500);
    await repo.updateAdmission(
      admission.id,
      {
        status: 'DISCHARGED',
        dischargedAt,
        dischargedBy: ctx.user.id,
        dischargeReason: reason,
        dischargeDisposition: 'DECEASED',
        updatedBy: ctx.user.id,
      },
      tx,
    );
    await auditService.record(
      ctx,
      {
        action: 'update',
        entity: 'ipd_admission',
        entityId: admission.id,
        patientId,
        summary: `Closed admission ${admission.admissionNumber}: the patient died (${billNote})`,
        changes: { status: { from: 'ADMITTED', to: 'DISCHARGED' } },
      },
      tx,
    );
    return admission.id;
  },
};
