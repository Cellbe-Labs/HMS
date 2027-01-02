import { randomUUID } from 'node:crypto';
import { auditService } from '../../audit/index.ts';
import { publish } from '../../common/events.ts';
import { assertVersion, staleRecord } from '../../common/optimistic-lock.ts';
import { businessRule, notFound } from '../../common/errors.ts';
import { toPage } from '../../common/pagination.ts';
import { prisma, type Db } from '../../database/client.ts';
import { billingService } from '../billing/index.ts';
import { insuranceService } from '../insurance/index.ts';
import { ipdService } from '../ipd/index.ts';
import { opdService } from '../opd/index.ts';
import { patientsService } from '../patients/index.ts';
import { settingsService } from '../settings/index.ts';
import { usersService } from '../auth/index.ts';
import { staffService } from '../staff/index.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { pharmacyRepository as repo } from './pharmacy.repository.ts';
import { safetyService } from './pharmacy.safety.service.ts';
import { assertDiscountAllowed, counterService, savePayments, settingsOf, settlePayments } from './pharmacy.counter.service.ts';
import { counterRepository as counter } from './pharmacy.counter.repository.ts';
import { roundToRupee } from './pharmacy.pricing.ts';
import { assertStoreChoice } from './pharmacy.stores.ts';
import { gstSplit, pharmacistOf, recordControlled, stamp, scope, hospitalToday, expiryState, returnedPerLine, sellLines, prescriberFor, allergyNote } from './pharmacy.shared.ts';

import type { CancelSaleBody, SettleCreditBody, CreateSaleBody, DispensePrescriptionBody, ListSalesQuery } from './pharmacy.schemas.ts';

// The bill's note and payer for a sale: self-pay unless a payer is chosen. A pre-authorisation must
// be the patient's and approved; its number goes on the bill's note so the claim can find it.
async function payerPart(ctx: AuthedContext, payer: CreateSaleBody['payer'], patientId: string, saleNumber: string, tx: Db) {
  const base = `Pharmacy sale ${saleNumber}`;
  if (!payer) return { note: base };
  const preauth = payer.preauthId ? await insuranceService.preauthForSale(ctx, payer.preauthId, patientId, tx) : null;
  return {
    note: preauth ? `${base}; pre-authorisation ${preauth.preauthNumber}` : base,
    payer: { tariffId: payer.tariffId, reason: payer.reason ?? '' },
  };
}

// A refill repeats an earlier sale of the same prescription for the same patient. Schedule X and
// NDPS medicines are never refilled: they need a new prescription.
const NO_REFILL_SCHEDULES = ['X', 'NDPS'];
// Runs in the dispense transaction with the earlier sale locked, so two refills at once cannot both pass the limit.
// A sale to an admitted patient (no separate payer) goes on the stay's running bill, so it shows
// once on the stay bill and at discharge. Any other sale makes its own draft bill. Returns the bill id.
async function billSale(
  ctx: AuthedContext,
  input: { patientId: string; payer: CreateSaleBody['payer'] },
  saleNumber: string,
  billItems: Awaited<ReturnType<typeof sellLines>>['billItems'],
  tx: Db,
) {
  if (!input.payer) {
    const running = await ipdService.runningBillFor(ctx, input.patientId, tx);
    if (running) {
      const added = await billingService.changeRunningBill(
        ctx,
        running.billId,
        {
          summary: `Added medicines from pharmacy sale ${saleNumber}`,
          add: billItems.map((b) => ({
            code: b.code,
            name: b.name,
            quantity: b.quantity,
            unitPriceMinor: b.unitPriceMinor,
            discountMinor: b.discountMinor,
            tax: b.taxName ? { name: b.taxName, rateBasisPoints: b.taxRateBasisPoints } : null,
            hsnSac: b.hsnSac,
            category: b.wardCategory,
          })),
        },
        tx,
      );
      if (added) return running.billId;
      // The stay bill is already final: this sale is billed on its own.
    }
  }
  return billingService.createSaleBill(ctx, { patientId: input.patientId, ...(await payerPart(ctx, input.payer, input.patientId, saleNumber, tx)), items: billItems }, tx);
}

async function assertRefillAllowed(ctx: AuthedContext, input: DispensePrescriptionBody, tx: Db) {
  if (!(await repo.lockSale(ctx.user.branchId, input.refillOfSaleId!, tx))) throw businessRule('INVALID_REFILL', 'A refill repeats an earlier sale of the same prescription for the same patient.');
  const earlier = await repo.findSaleById(ctx.user.branchId, input.refillOfSaleId!, tx);
  if (!earlier || earlier.status !== 'COMPLETED' || earlier.prescriptionId !== input.visitId || earlier.patientId !== input.patientId) {
    throw businessRule('INVALID_REFILL', 'A refill repeats an earlier sale of the same prescription for the same patient.');
  }
  const medicines = await repo.findMedicinesByIds(ctx.user.branchId, [...new Set(input.items.map((i) => i.medicineId))], tx);
  const banned = medicines.find((m) => m.schedule && NO_REFILL_SCHEDULES.includes(m.schedule));
  if (banned) throw businessRule('REFILL_NOT_ALLOWED', `${banned.name} is a Schedule ${banned.schedule} drug and cannot be refilled. It needs a new prescription.`, { medicineId: banned.id });
  // The first fill is not a refill: refills used = completed sales of the prescription less one.
  const { maxRefills } = await settingsOf(ctx, tx);
  const used = Math.max(0, (await repo.countCompletedSalesOfPrescription(ctx.user.branchId, input.visitId, tx)) - 1);
  if (used >= maxRefills) {
    throw businessRule('REFILL_LIMIT_REACHED', maxRefills === 0 ? 'Refills are switched off in the pharmacy settings. This prescription needs a new fill from the doctor.' : `This prescription has had its ${maxRefills} refill${maxRefills === 1 ? '' : 's'} already. It needs a new prescription.`, { refillsUsed: used, refillsAllowed: maxRefills });
  }
}

const discountNote = (discountMinor: number, reason: string | null, overridden: boolean) =>
  discountMinor > 0 ? `; discount ₹${(discountMinor / 100).toFixed(2)}: ${reason}${overridden ? ' (above the limit, approved by override)' : ''}` : '';

export const salesService = {
  // ---- Prescriptions --------------------------------------------------------

  async listPrescriptions(ctx: AuthedContext, query: { doctorId?: string; date?: string; search?: string; page: number; pageSize: number }) {
    const { rows, total } = await opdService.listCompletedPrescriptions(ctx, query);
    const patientIds = [...new Set(rows.map((r) => r.patientId))];
    const doctorIds = [...new Set(rows.map((r) => r.doctorId))];

    const [patients, doctorNames] = await Promise.all([
      patientsService.briefs(ctx, patientIds),
      staffService.names(ctx, doctorIds),
    ]);

    // Check if sales exist for these visits to determine status
    const visitIds = rows.map((r) => r.id);
    const sales = await repo.findCompletedSalesForPrescriptions(ctx.user.branchId, visitIds);
    const dispensedVisitIds = new Set(sales.map((s) => s.prescriptionId));

    const data = rows.map((v) => {
      const p = patients.get(v.patientId);
      const isDispensed = dispensedVisitIds.has(v.id);

      return {
        visitId: v.id,
        visitNumber: v.visitNumber,
        patientId: v.patientId,
        patientName: p?.fullName ?? 'Unknown patient',
        uhid: p?.mrn ?? '',
        doctorId: v.doctorId,
        doctorName: doctorNames.get(v.doctorId) ?? 'Doctor',
        completedAt: v.completedAt!.toISOString(),
        itemCount: v.medicines.length,
        status: isDispensed ? ('DISPENSED' as const) : ('PENDING' as const),
      };
    });

    return toPage(data, total, query);
  },

  async getPrescription(ctx: AuthedContext, visitId: string) {
    const visit = await opdService.findCompletedVisit(ctx, visitId);
    if (!visit) throw notFound('Completed visit or prescription');

    const [patient, doctorNames, allergies] = await Promise.all([
      patientsService.brief(ctx, visit.patientId),
      staffService.names(ctx, [visit.doctorId]),
      patientsService.allergies(ctx, visit.patientId),
    ]);

    // Match each prescription item to medicines in stock
    const { date: today } = await hospitalToday(ctx);

    const items = await Promise.all(
      visit.medicines.map(async (item: { id: string; medicineId: string | null; medicine: string; dose: string; frequency: string; duration: string; instructions: string | null }) => {
        // The linked medicine, else the one whose code or name the doctor wrote.
        let medicine = item.medicineId ? await repo.findMedicineById(ctx.user.branchId, item.medicineId) : null;
        if (!medicine) {
          const match = await repo.findMedicineByCodeOrName(ctx.user.branchId, item.medicine);
          if (match) {
            medicine = await repo.findMedicineById(ctx.user.branchId, match.id);
          }
        }

        const availableBatches = medicine
          ? medicine.batches.filter((b) => b.quantity > 0 && b.expiryDate >= today)
          : [];

        const availableStock = availableBatches.reduce((sum, b) => sum + b.quantity, 0);

        return {
          id: item.id,
          medicine: item.medicine,
          medicineId: medicine?.id ?? null,
          dose: item.dose,
          frequency: item.frequency,
          duration: item.duration,
          instructions: item.instructions,
          availableStock,
          availableBatches: availableBatches.map((b) => ({
            id: b.id,
            medicineId: medicine!.id,
            medicineName: medicine!.name,
            medicineCode: medicine!.code,
            batchNumber: b.batchNumber,
            expiryDate: b.expiryDate.toISOString().slice(0, 10),
            quantity: b.quantity,
            unitCostMinor: b.unitCostMinor,
            mrpMinor: b.mrpMinor,
            receivedAt: b.receivedAt.toISOString(),
            ...expiryState(b.expiryDate, today),
          })),
        };
      }),
    );

    // Compute age
    let age = 'Unknown';
    if (patient.dateOfBirth) {
      const birth = new Date(patient.dateOfBirth);
      const diffMs = Date.now() - birth.getTime();
      const years = Math.floor(diffMs / (365.25 * 24 * 60 * 60 * 1000));
      age = `${years} y`;
    }

    // What the last dispense of this prescription gave (free scheme units left out), so it can be repeated as a refill.
    const last = await repo.findLastSaleOfPrescription(ctx.user.branchId, visit.id);
    const { maxRefills } = await settingsOf(ctx);
    const fills = last ? await repo.countCompletedSalesOfPrescription(ctx.user.branchId, visit.id) : 0;

    return {
      refillsUsed: Math.max(0, fills - 1),
      refillsAllowed: maxRefills,
      lastSale: last
        ? { id: last.id, saleNumber: last.saleNumber, lines: last.lines.filter((l) => !l.isScheme && l.prescriptionItemId).map((l) => ({ prescriptionItemId: l.prescriptionItemId!, medicineId: l.medicineId, quantity: l.quantity })) }
        : null,
      visitId: visit.id,
      visitNumber: visit.visitNumber,
      patientId: visit.patientId,
      patientName: patient.fullName,
      uhid: patient.mrn,
      gender: patient.gender ?? 'OTHER',
      age,
      allergies,
      doctorId: visit.doctorId,
      doctorName: doctorNames.get(visit.doctorId) ?? 'Doctor',
      completedAt: visit.completedAt!.toISOString(),
      diagnosis: visit.diagnosis,
      items,
    };
  },

  // ---- Dispense Prescription ------------------------------------------------

  async dispense(ctx: AuthedContext, input: DispensePrescriptionBody) {
    const visit = await opdService.findCompletedVisit(ctx, input.visitId);
    if (!visit) throw notFound('Prescription visit');
    if (visit.patientId !== input.patientId) {
      throw businessRule('PATIENT_MISMATCH', 'Prescription does not belong to the selected patient.');
    }
    // A line given in place of the prescribed medicine records why.
    const prescribed = new Map(visit.medicines.map((m) => [m.id, m]));
    for (const item of input.items) {
      if (!item.prescriptionItemId) continue;
      const line = prescribed.get(item.prescriptionItemId);
      if (!line) throw businessRule('INVALID_PRESCRIPTION_LINE', 'A dispensed line does not belong to this prescription.');
      if (line.medicineId && line.medicineId !== item.medicineId && !item.substitutionReason) {
        throw businessRule('SUBSTITUTION_REASON_REQUIRED', `Give the reason for dispensing a different medicine in place of ${line.medicine}.`);
      }
    }

    const [patient, allergies, prescriber] = await Promise.all([
      patientsService.brief(ctx, input.patientId),
      patientsService.allergies(ctx, input.patientId),
      prescriberFor(ctx, input, visit.doctorId),
    ]);
    if (patient.deceasedAt) throw businessRule('PATIENT_DECEASED', 'This patient has died. Medicines cannot be dispensed to them.');
    const safety = await safetyService.assertSafe(ctx, { patientId: input.patientId, visitId: input.visitId, items: input.items, overrideReason: input.safetyOverrideReason });

    const pharmacist = await pharmacistOf(ctx);
    const storeId = await assertStoreChoice(ctx, input.storeId);
    return prisma.$transaction(async (tx) => {
      if (input.refillOfSaleId) await assertRefillAllowed(ctx, input, tx);
      const saleNumber = await settingsService.nextId(ctx, 'pharmacy_sale', tx);
      const saleId = randomUUID();
      const lines = await sellLines(
        ctx,
        input.items,
        {
          allergies,
          allergyOverrideReason: input.allergyOverrideReason,
          movementType: 'DISPENSE',
          referenceId: saleId,
          referenceNumber: saleNumber,
          note: `Dispensed for prescription ${visit.visitNumber}`,
          patientId: input.patientId,
          prescriber,
          billDiscount: { percent: input.billDiscountPercent, minor: input.billDiscountMinor },
          priceListId: input.priceListId,
          schemes: true,
          marginOverrideReason: input.marginOverrideReason,
          storeId,
        },
        tx,
      );
      const discountOverridden = await assertDiscountAllowed(ctx, { discountMinor: lines.discountMinor, subtotalMinor: lines.subtotalMinor, reason: input.discountReason }, tx);
      const billId = await billSale(ctx, input, saleNumber, lines.billItems, tx);
      const sale = await repo.createSale(
        {
          ...scope(ctx),
          ...stamp(ctx),
          id: saleId,
          saleNumber,
          patientId: input.patientId,
          prescriptionId: input.visitId,
          billId,
          status: 'COMPLETED',
          subtotalMinor: lines.subtotalMinor,
          taxMinor: lines.taxMinor,
          totalMinor: lines.totalMinor,
          discountMinor: lines.discountMinor,
          billDiscountMinor: lines.billDiscountMinor,
          discountReason: lines.discountMinor > 0 ? input.discountReason : null,
          prescriberName: prescriber.name,
          prescriberRegistrationNumber: prescriber.registrationNumber,
          priceListId: input.priceListId,
          priceListName: lines.priceListName,
          note: input.note,
          ...pharmacist,
        },
        lines.saleLines,
        tx,
      );
      await safetyService.afterSale(ctx, { saleId: sale.id, saleNumber, patientId: input.patientId, visitId: input.visitId, items: input.items, safety, overrideReason: input.safetyOverrideReason }, tx);
      await auditService.record(
        ctx,
        {
          action: 'create',
          entity: 'pharmacy_sale',
          entityId: sale.id,
          patientId: input.patientId,
          summary: `${input.refillOfSaleId ? 'Refilled' : 'Dispensed'} prescription ${visit.visitNumber} to ${patient.mrn} (${saleNumber}, ₹${(lines.totalMinor / 100).toFixed(2)})${discountNote(lines.discountMinor, input.discountReason, discountOverridden)}${allergyNote(lines.allergyWarnings, input.allergyOverrideReason)}`,
        },
        tx,
      );
      return this.getSale(ctx, sale.id, tx);
    });
  },

  // ---- Sales (Counter / Walk-in) --------------------------------------------

  async listSales(ctx: AuthedContext, query: ListSalesQuery) {
    const { rows, total } = await repo.listSales(ctx.user.branchId, query);
    const patientIds = rows.map((r) => r.patientId).filter((id): id is string => Boolean(id));
    const patients = await patientsService.briefs(ctx, patientIds);

    const data = rows.map((r) => {
      const p = r.patientId ? patients.get(r.patientId) : null;
      return {
        id: r.id,
        saleNumber: r.saleNumber,
        patientId: r.patientId,
        patientName: p?.fullName ?? 'Walk-in customer',
        uhid: p?.mrn ?? null,
        prescriptionId: r.prescriptionId,
        billId: r.billId,
        status: r.status,
        subtotalMinor: r.subtotalMinor,
        taxMinor: r.taxMinor,
        totalMinor: r.totalMinor,
        itemCount: r._count.lines,
        createdAt: r.createdAt.toISOString(),
      };
    });

    return toPage(data, total, query);
  },

  async getSale(ctx: AuthedContext, id: string, db: Db = prisma) {
    const sale = await repo.findSaleById(ctx.user.branchId, id, db);
    if (!sale) throw notFound('Pharmacy sale');

    const patient = sale.patientId ? await patientsService.brief(ctx, sale.patientId, db) : null;

    let billNumber: string | null = null;
    let payer: Awaited<ReturnType<typeof billingService.payerSummary>> = null;
    if (sale.billId) {
      billNumber = await billingService.billNumber(ctx, sale.billId, db);
      payer = await billingService.payerSummary(ctx, sale.billId, db);
    }

    // What each line has already had returned, so the return form can cap it.
    const returned = returnedPerLine(sale.lines, await repo.returnLinesOfSale(sale.id, db));
    const { drugLicenceNumber } = await settingsService.getHospitalSummary(ctx.user.hospitalId);
    // What the doctor wrote for each prescribed line (dose, how often, how long, advice), for the medicine label.
    let visit: Awaited<ReturnType<typeof opdService.findCompletedVisit>> | null = null;
    if (sale.prescriptionId) {
      try {
        visit = (await opdService.findCompletedVisit(ctx, sale.prescriptionId)) ?? null;
      } catch {
        visit = null;
      }
    }
    const written = new Map((visit?.medicines ?? []).map((m) => [m.id, m]));
    const [payments, names, { invoiceTerms }] = await Promise.all([counter.paymentsOfSale(sale.id, db), usersService.names(ctx, [sale.createdBy]), counterService.getCounterSettings(ctx)]);

    return {
      id: sale.id,
      saleNumber: sale.saleNumber,
      patientId: sale.patientId,
      patientName: patient?.fullName ?? 'Walk-in customer',
      uhid: patient?.mrn ?? null,
      patientPhone: patient?.phone ?? null,
      patientAddress: patient?.address ?? null,
      prescriptionId: sale.prescriptionId,
      billId: sale.billId,
      billNumber,
      // Who else pays (insurer, TPA, company, scheme) and how the total splits; null for self-pay.
      payer:
        payer && payer.kind !== 'SELF'
          ? { kind: payer.kind, name: payer.name, tariffName: payer.tariffName, coveredMinor: payer.payerShareMinor, patientShareMinor: payer.patientShareMinor, preauthNumber: /pre-authorisation (\S+)/.exec(payer.note ?? '')?.[1] ?? null }
          : null,
      status: sale.status,
      subtotalMinor: sale.subtotalMinor,
      taxMinor: sale.taxMinor,
      totalMinor: sale.totalMinor,
      discountMinor: sale.discountMinor,
      billDiscountMinor: sale.billDiscountMinor,
      discountReason: sale.discountReason,
      priceListId: sale.priceListId,
      priceListName: sale.priceListName,
      roundOffMinor: sale.roundOffMinor,
      payableMinor: sale.totalMinor + sale.roundOffMinor,
      tenderedMinor: sale.tenderedMinor,
      changeMinor: sale.changeMinor,
      payments: payments.map((p) => ({ mode: p.mode, amountMinor: p.amountMinor, reference: p.reference })),
      // A sale on account: who owes it, when it falls due and what is still unpaid; null for any other sale.
      credit: sale.creditClientName
        ? {
            clientName: sale.creditClientName,
            dueDate: sale.creditDueDate ? sale.creditDueDate.toISOString().slice(0, 10) : null,
            reference: sale.creditReference,
            paidMinor: payments.reduce((sum, p) => sum + p.amountMinor, 0),
            outstandingMinor: Math.max(sale.totalMinor + sale.roundOffMinor - payments.reduce((sum, p) => sum + p.amountMinor, 0), 0),
          }
        : null,
      prescriberName: sale.prescriberName,
      prescriberRegistrationNumber: sale.prescriberRegistrationNumber,
      cashierName: sale.createdBy ? (names.get(sale.createdBy) ?? null) : null,
      terms: invoiceTerms,
      note: sale.note,
      version: sale.version,
      pharmacistName: sale.pharmacistName,
      pharmacistRegistrationNumber: sale.pharmacistRegistrationNumber,
      drugLicenceNumber,
      cancelReason: sale.cancelReason,
      cgstMinor: sale.lines.reduce((sum, l) => sum + gstSplit(l.taxMinor).cgstMinor, 0),
      sgstMinor: sale.lines.reduce((sum, l) => sum + gstSplit(l.taxMinor).sgstMinor, 0),
      itemCount: sale.lines.length,
      createdAt: sale.createdAt.toISOString(),
      lines: sale.lines.map((l) => ({
        id: l.id,
        medicineId: l.medicineId,
        medicineName: l.medicine.name,
        batchId: l.batchId,
        batchNumber: l.batch.batchNumber,
        expiryDate: l.batch.expiryDate.toISOString().slice(0, 10),
        quantity: l.quantity,
        returnedQuantity: returned.get(l.id) ?? 0,
        unitPriceMinor: l.unitPriceMinor,
        taxPercent: l.taxPercent,
        hsnCode: l.hsnCode,
        taxMinor: l.taxMinor,
        discountMinor: l.discountMinor + l.billDiscountShareMinor,
        mrpMinor: l.mrpMinor,
        priceSource: l.priceSource,
        markdownPercent: l.markdownPercent,
        isScheme: l.isScheme,
        schemeLabel: l.schemeLabel,
        dosage: (() => {
          const m = l.prescriptionItemId ? written.get(l.prescriptionItemId) : undefined;
          return m ? [m.dose, m.frequency, m.duration].filter(Boolean).join(', ') : null;
        })(),
        instructions: (l.prescriptionItemId ? written.get(l.prescriptionItemId)?.instructions : null) ?? null,
        totalMinor: l.totalMinor,
        substitutionReason: l.substitutionReason,
        batchOverrideReason: l.batchOverrideReason,
        ...gstSplit(l.taxMinor),
      })),
    };
  },

  // Takes a completed sale back: stock returns to the batches it came from, the draft bill is
  // cancelled, and the controlled-drug register gets the reversing rows. Not once anything was returned.
  async cancelSale(ctx: AuthedContext, id: string, input: CancelSaleBody) {
    return prisma.$transaction(async (tx) => {
      if (!(await repo.lockSale(ctx.user.branchId, id, tx))) throw notFound('Pharmacy sale');
      const sale = await repo.findSaleById(ctx.user.branchId, id, tx);
      if (!sale) throw notFound('Pharmacy sale');
      assertVersion('pharmacy sale', sale, input.version);
      if (sale.status === 'CANCELLED') throw businessRule('SALE_CANCELLED', 'This sale is already cancelled.');
      if ((await repo.returnLinesOfSale(sale.id, tx)).length > 0) {
        throw businessRule('SALE_HAS_RETURNS', 'Part of this sale has been returned, so it cannot be cancelled. Return the rest instead.');
      }
      if (await repo.findIndentBySaleId(sale.id, tx)) {
        throw businessRule('SALE_ON_INDENT', 'These medicines were given on a ward indent. Return them from the indent instead.');
      }
      if (sale.billId && (await billingService.isRunningBill(ctx, sale.billId, tx))) {
        // Sold onto a stay's running bill: take the lines off it rather than cancel the stay's bill.
        const credited = await billingService.changeRunningBill(
          ctx,
          sale.billId,
          { summary: `Pharmacy sale ${sale.saleNumber} cancelled`, credit: sale.lines.map((l) => ({ code: l.medicine.code, unitPriceMinor: l.unitPriceMinor, quantity: l.quantity })) },
          tx,
        );
        if (!credited) throw businessRule('SALE_BILL_FINAL', 'The stay bill is already final. Return the medicines instead, and the cashier refunds.');
      } else if (sale.billId) await billingService.cancelSaleBill(ctx, sale.billId, `Pharmacy sale ${sale.saleNumber} cancelled: ${input.reason}`, tx);
      if (!(await repo.cancelSale(sale.id, { reason: input.reason, userId: ctx.user.id }, input.version, tx))) throw staleRecord('pharmacy sale');

      const note = `Sale cancelled: ${input.reason}`;
      for (const line of sale.lines) {
        const balance = (await repo.changeStock(line.medicineId, line.batchId, line.quantity, tx))!;
        await repo.createMovement(
          { ...scope(ctx), medicineId: line.medicineId, batchId: line.batchId, type: 'RETURN', quantity: line.quantity, balanceAfter: balance, referenceId: sale.id, referenceNumber: sale.saleNumber, note, createdBy: ctx.user.id },
          tx,
        );
        await recordControlled(
          ctx,
          { id: line.medicineId, schedule: line.medicine.schedule },
          line.batchId,
          { entryType: 'RETURN', quantity: line.quantity, referenceId: sale.id, referenceNumber: sale.saleNumber, patientId: sale.patientId, note },
          tx,
        );
      }
      await auditService.record(
        ctx,
        {
          action: 'update',
          entity: 'pharmacy_sale',
          entityId: sale.id,
          patientId: sale.patientId ?? undefined,
          summary: `Cancelled sale ${sale.saleNumber}: ${input.reason}`,
          changes: { status: { from: 'COMPLETED', to: 'CANCELLED' } },
        },
        tx,
      );
      return this.getSale(ctx, sale.id, tx);
    });
  },

  // Money received later on a sale on account: one or more payments, at most what is outstanding. The
  // sale row is locked first, so two receipts at once cannot both pass the limit.
  async settleCredit(ctx: AuthedContext, id: string, input: SettleCreditBody) {
    return prisma.$transaction(async (tx) => {
      if (!(await repo.lockSale(ctx.user.branchId, id, tx))) throw notFound('Pharmacy sale');
      const sale = await repo.findSaleById(ctx.user.branchId, id, tx);
      if (!sale) throw notFound('Pharmacy sale');
      if (sale.status !== 'COMPLETED') throw businessRule('SALE_CANCELLED', 'This sale is cancelled.');
      if (!sale.creditClientName) throw businessRule('NOT_A_CREDIT_SALE', 'This sale was paid at the counter.');
      assertVersion('pharmacy sale', sale, input.version);
      const paid = (await counter.paymentsOfSale(sale.id, tx)).reduce((sum, p) => sum + p.amountMinor, 0);
      const outstanding = sale.totalMinor + sale.roundOffMinor - paid;
      const receiving = input.payments.reduce((sum, p) => sum + p.amountMinor, 0);
      if (receiving > outstanding) {
        throw businessRule('OVER_PAYMENT', `${sale.creditClientName} owes ₹${(outstanding / 100).toFixed(2)}; the payments come to ₹${(receiving / 100).toFixed(2)}.`, { outstandingMinor: outstanding });
      }
      const day = (await hospitalToday(ctx)).day;
      const saved = await savePayments(ctx, sale.id, input.payments, tx);
      for (const p of saved) {
        await publish(ctx, { name: 'PharmacyCreditReceived', paymentId: p.id, saleNumber: sale.saleNumber, amountMinor: p.amountMinor, mode: p.mode, receivedOn: day, branchId: ctx.user.branchId, hospitalId: ctx.user.hospitalId }, tx);
      }
      await auditService.record(
        ctx,
        { action: 'update', entity: 'pharmacy_sale', entityId: sale.id, summary: `Received ₹${(receiving / 100).toFixed(2)} from ${sale.creditClientName} on sale ${sale.saleNumber}` },
        tx,
      );
      return this.getSale(ctx, sale.id, tx);
    });
  },

  async createSale(ctx: AuthedContext, input: CreateSaleBody) {
    const allergies = input.patientId ? await patientsService.allergies(ctx, input.patientId) : [];
    const safety = await safetyService.assertSafe(ctx, { patientId: input.patientId, items: input.items, overrideReason: input.safetyOverrideReason });
    if (input.externalPrescriptionId) await safetyService.assertExternalUsable(ctx, input.externalPrescriptionId);

    const pharmacist = await pharmacistOf(ctx);
    const storeId = await assertStoreChoice(ctx, input.storeId);
    return prisma.$transaction(async (tx) => {
      const saleNumber = await settingsService.nextId(ctx, 'pharmacy_sale', tx);
      const saleId = randomUUID();
      const lines = await sellLines(
        ctx,
        input.items,
        {
          allergies,
          allergyOverrideReason: input.allergyOverrideReason,
          movementType: 'SALE',
          referenceId: saleId,
          referenceNumber: saleNumber,
          note: 'Counter sale',
          patientId: input.patientId,
          prescriber: { name: input.prescriberName, registrationNumber: input.prescriberRegistrationNumber },
          billDiscount: { percent: input.billDiscountPercent, minor: input.billDiscountMinor },
          priceListId: input.priceListId,
          schemes: true,
          marginOverrideReason: input.marginOverrideReason,
          storeId,
        },
        tx,
      );
      const discountOverridden = await assertDiscountAllowed(ctx, { discountMinor: lines.discountMinor, subtotalMinor: lines.subtotalMinor, reason: input.discountReason }, tx);
      const payments = input.payments ?? [];
      const tenderedMinor = input.tenderedMinor ?? null;
      if (input.patientId && (payments.length > 0 || tenderedMinor !== null)) {
        throw businessRule('PAYMENT_ON_BILL', 'A sale for a registered patient goes on their bill and is paid at billing. Leave the payment out.');
      }
      // A walk-in sale is paid here and rounded to the whole rupee; a patient's goes on their bill as it is.
      const roundOffMinor = input.patientId ? 0 : roundToRupee(lines.totalMinor) - lines.totalMinor;
      // On account: a walk-in sale billed to a corporate client later; nothing is paid at the counter.
      if (input.credit && (input.patientId || payments.length > 0 || tenderedMinor !== null)) {
        throw businessRule('CREDIT_SALE_NOT_PAID_NOW', 'A sale on account is for a walk-in customer and nothing is paid at the counter. Leave the patient and the payment out.');
      }
      const settled = input.patientId || input.credit ? null : settlePayments(lines.totalMinor + roundOffMinor, payments, tenderedMinor);
      if (input.payer && !input.patientId) throw businessRule('PAYER_NEEDS_PATIENT', 'Choose the patient: a sale to an insurer or company is billed to a patient.');
      const billId = input.patientId
        ? await billSale(ctx, { patientId: input.patientId, payer: input.payer }, saleNumber, lines.billItems, tx)
        : null;
      const sale = await repo.createSale(
        {
          ...scope(ctx),
          ...stamp(ctx),
          id: saleId,
          saleNumber,
          patientId: input.patientId,
          billId,
          status: 'COMPLETED',
          subtotalMinor: lines.subtotalMinor,
          taxMinor: lines.taxMinor,
          totalMinor: lines.totalMinor,
          discountMinor: lines.discountMinor,
          billDiscountMinor: lines.billDiscountMinor,
          discountReason: lines.discountMinor > 0 ? input.discountReason : null,
          roundOffMinor,
          tenderedMinor: settled?.tenderedMinor ?? null,
          changeMinor: settled?.changeMinor ?? 0,
          prescriberName: input.prescriberName,
          prescriberRegistrationNumber: input.prescriberRegistrationNumber,
          priceListId: input.priceListId,
          priceListName: lines.priceListName,
          creditClientName: input.credit?.clientName ?? null,
          creditDueDate: input.credit?.dueDate ? new Date(`${input.credit.dueDate}T00:00:00.000Z`) : null,
          creditReference: input.credit?.reference ?? null,
          note: input.note,
          ...pharmacist,
        },
        lines.saleLines,
        tx,
      );
      if (settled) await savePayments(ctx, sale.id, settled.rows, tx);
      if (input.credit) {
        await publish(ctx, { name: 'PharmacyCreditSaleMade', saleId: sale.id, saleNumber, totalMinor: lines.totalMinor + roundOffMinor, taxMinor: lines.taxMinor, day: (await hospitalToday(ctx)).day, branchId: ctx.user.branchId, hospitalId: ctx.user.hospitalId }, tx);
      }
      await safetyService.afterSale(ctx, { saleId: sale.id, saleNumber, patientId: input.patientId, items: input.items, safety, overrideReason: input.safetyOverrideReason, externalPrescriptionId: input.externalPrescriptionId }, tx);
      await auditService.record(
        ctx,
        {
          action: 'create',
          entity: 'pharmacy_sale',
          entityId: sale.id,
          patientId: input.patientId ?? undefined,
          summary: `Counter sale ${saleNumber} (₹${(lines.totalMinor / 100).toFixed(2)}${settled ? `, paid by ${[...new Set(settled.rows.map((p) => p.mode))].join('+')}` : input.credit ? `, on account to ${input.credit.clientName}` : ''})${discountNote(lines.discountMinor, input.discountReason, discountOverridden)}${allergyNote(lines.allergyWarnings, input.allergyOverrideReason)}`,
        },
        tx,
      );
      return this.getSale(ctx, sale.id, tx);
    });
  },

};
