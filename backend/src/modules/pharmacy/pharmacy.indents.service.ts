import { randomUUID } from 'node:crypto';
import { auditService } from '../../audit/index.ts';
import { businessRule, notFound } from '../../common/errors.ts';
import { assertVersion, staleRecord } from '../../common/optimistic-lock.ts';
import { toPage } from '../../common/pagination.ts';
import { prisma, type Db } from '../../database/client.ts';
import { usersService } from '../auth/index.ts';
import { billingService } from '../billing/index.ts';
import { ipdService } from '../ipd/index.ts';
import { patientsService } from '../patients/index.ts';
import { settingsService } from '../settings/index.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { pharmacyRepository as repo } from './pharmacy.repository.ts';
import { stamp, scope, hospitalToday, returnedPerLine, allocateFirstExpiry, sellLines, allergyNote } from './pharmacy.shared.ts';
import type { Indent, SaleItem } from './pharmacy.shared.ts';
import type { CancelIndentBody, CreateIndentBody, DispenseIndentBody, IndentMedicinesQuery, ListIndentsQuery } from './pharmacy.schemas.ts';

export const indentsService = {
  // ---- Ward indents ---------------------------------------------------------
  // A ward asks for an admitted patient's medicines; the pharmacist dispenses them first expiry
  // first, and the cost goes on the admission's running bill. Ward returns go through createReturn.

  // Active medicines a ward can ask for, with what is in stock (no prices or batches).
  async listIndentMedicines(ctx: AuthedContext, query: IndentMedicinesQuery) {
    const { rows, total } = await repo.listMedicines(ctx.user.branchId, { ...query, isActive: true, lowStock: undefined, category: undefined });
    const data = rows.map((m) => ({ id: m.id, code: m.code, name: m.name, genericName: m.genericName, form: m.form, strength: m.strength, unit: m.unit, quantityOnHand: m.quantityOnHand }));
    return toPage(data, total, query);
  },

  // The admission a ward is asking for, with the patient's allergies. Audited as a patient read.
  async indentAdmission(ctx: AuthedContext, admissionId: string) {
    const admission = await ipdService.admissionBrief(ctx, admissionId);
    const [patient, allergies] = await Promise.all([patientsService.brief(ctx, admission.patientId), patientsService.allergies(ctx, admission.patientId)]);
    await auditService.record(ctx, {
      action: 'read',
      entity: 'ipd_admission',
      entityId: admission.id,
      patientId: admission.patientId,
      summary: `Opened admission ${admission.admissionNumber} to ask the pharmacy for medicines`,
    });
    return {
      admissionId: admission.id,
      admissionNumber: admission.admissionNumber,
      patientId: admission.patientId,
      patientName: patient.fullName,
      uhid: patient.mrn,
      wardName: admission.wardName,
      bedCode: admission.bedCode,
      status: admission.status,
      allergies,
    };
  },

  async listIndents(ctx: AuthedContext, query: ListIndentsQuery) {
    const { rows, total } = await repo.listIndents(ctx.user.branchId, query);
    const [patients, names] = await Promise.all([
      patientsService.briefs(ctx, rows.map((r) => r.patientId)),
      usersService.names(ctx, rows.map((r) => r.createdBy)),
    ]);
    const data = rows.map((r) => {
      const p = patients.get(r.patientId);
      return {
        id: r.id,
        indentNumber: r.indentNumber,
        status: r.status,
        admissionId: r.admissionId,
        admissionNumber: r.admissionNumber,
        patientId: r.patientId,
        patientName: p?.fullName ?? 'Unknown patient',
        uhid: p?.mrn ?? '',
        wardName: r.wardName,
        bedCode: r.bedCode,
        lineCount: r._count.lines,
        requestedByName: r.createdBy ? (names.get(r.createdBy) ?? null) : null,
        createdAt: r.createdAt.toISOString(),
        dispensedAt: r.dispensedAt?.toISOString() ?? null,
      };
    });
    return toPage(data, total, query);
  },

  async getIndent(ctx: AuthedContext, id: string) {
    const indent = await repo.findIndentById(ctx.user.branchId, id);
    if (!indent) throw notFound('Ward indent');
    const data = await this.indentDetail(ctx, indent);
    await auditService.record(ctx, {
      action: 'read',
      entity: 'pharmacy_indent',
      entityId: indent.id,
      patientId: indent.patientId,
      summary: `Viewed ward indent ${indent.indentNumber}`,
    });
    return data;
  },

  async indentDetail(ctx: AuthedContext, indent: Indent, db: Db = prisma) {
    const { date: today } = await hospitalToday(ctx);
    const [patient, allergies, names, sale, available] = await Promise.all([
      patientsService.brief(ctx, indent.patientId, db),
      patientsService.allergies(ctx, indent.patientId),
      usersService.names(ctx, [indent.createdBy, indent.dispensedBy, indent.cancelledBy]),
      indent.saleId ? repo.findSaleById(ctx.user.branchId, indent.saleId, db) : Promise.resolve(null),
      Promise.all(indent.lines.map(async (l) => (await repo.findAvailableBatchesForMedicine(ctx.user.branchId, l.medicineId, today, db)).reduce((sum, b) => sum + b.quantity, 0))),
    ]);
    // Returned per medicine: each medicine is on an indent once, so its sale lines add up to it.
    const returnedByMedicine = new Map<string, number>();
    if (sale) {
      const perLine = returnedPerLine(sale.lines, await repo.returnLinesOfSale(sale.id, db));
      for (const l of sale.lines) returnedByMedicine.set(l.medicineId, (returnedByMedicine.get(l.medicineId) ?? 0) + (perLine.get(l.id) ?? 0));
    }
    const nameOf = (userId: string | null) => (userId ? (names.get(userId) ?? null) : null);
    return {
      id: indent.id,
      indentNumber: indent.indentNumber,
      status: indent.status,
      admissionId: indent.admissionId,
      admissionNumber: indent.admissionNumber,
      patientId: indent.patientId,
      patientName: patient.fullName,
      uhid: patient.mrn,
      wardName: indent.wardName,
      bedCode: indent.bedCode,
      lineCount: indent.lines.length,
      requestedByName: nameOf(indent.createdBy),
      createdAt: indent.createdAt.toISOString(),
      dispensedAt: indent.dispensedAt?.toISOString() ?? null,
      note: indent.note,
      allergies,
      dispensedByName: nameOf(indent.dispensedBy),
      cancelledAt: indent.cancelledAt?.toISOString() ?? null,
      cancelledByName: nameOf(indent.cancelledBy),
      cancelReason: indent.cancelReason,
      saleId: indent.saleId,
      saleNumber: sale?.saleNumber ?? null,
      totalMinor: sale?.totalMinor ?? null,
      version: indent.version,
      lines: indent.lines.map((l, idx) => ({
        id: l.id,
        medicineId: l.medicineId,
        medicineName: l.medicine.name,
        medicineCode: l.medicine.code,
        genericName: l.medicine.genericName,
        form: l.medicine.form,
        strength: l.medicine.strength,
        unit: l.medicine.unit,
        quantity: l.quantity,
        dispensedQuantity: l.dispensedQuantity,
        returnedQuantity: returnedByMedicine.get(l.medicineId) ?? 0,
        availableQuantity: available[idx] ?? 0,
        unitPriceMinor: l.medicine.priceMinor,
        taxPercent: l.medicine.taxPercent,
        note: l.note,
      })),
    };
  },

  async createIndent(ctx: AuthedContext, input: CreateIndentBody) {
    const admission = await ipdService.admissionBrief(ctx, input.admissionId);
    if (admission.status !== 'ADMITTED') {
      throw businessRule('ADMISSION_NOT_ACTIVE', 'This patient has been discharged. Medicines are asked for from the ward only during the stay.');
    }
    const ids = input.lines.map((l) => l.medicineId);
    const medicines = await repo.findMedicinesByIds(ctx.user.branchId, ids);
    if (medicines.length !== ids.length || medicines.some((m) => !m.isActive)) {
      throw businessRule('INVALID_MEDICINE', 'One of the medicines is inactive or not found.');
    }

    return prisma.$transaction(async (tx) => {
      const indentNumber = await settingsService.nextId(ctx, 'pharmacy_indent', tx);
      const indent = await repo.createIndent(
        {
          ...scope(ctx),
          ...stamp(ctx),
          indentNumber,
          admissionId: admission.id,
          admissionNumber: admission.admissionNumber,
          patientId: admission.patientId,
          wardName: admission.wardName,
          bedCode: admission.bedCode,
          note: input.note,
        },
        input.lines.map((l) => ({ ...scope(ctx), medicineId: l.medicineId, quantity: l.quantity, note: l.note })),
        tx,
      );
      await auditService.record(
        ctx,
        {
          action: 'create',
          entity: 'pharmacy_indent',
          entityId: indent.id,
          patientId: admission.patientId,
          summary: `Ward indent ${indentNumber} for admission ${admission.admissionNumber} (${input.lines.length} medicines) from ${admission.wardName}`,
        },
        tx,
      );
      return this.indentDetail(ctx, (await repo.findIndentById(ctx.user.branchId, indent.id, tx))!, tx);
    });
  },

  // Dispenses an indent once, in part when stock is short: each line takes from unexpired batches
  // first expiry first, a recorded drug allergy stops it until a reason is given, stock is taken
  // with conditional updates, and the medicines go on the admission's running bill, all in one
  // transaction. The indent is claimed first, so two pharmacists cannot both dispense it.
  async dispenseIndent(ctx: AuthedContext, id: string, input: DispenseIndentBody) {
    const indent = await repo.findIndentById(ctx.user.branchId, id);
    if (!indent) throw notFound('Ward indent');
    const notOpen = (status: string) =>
      businessRule('INDENT_NOT_OPEN', status === 'DISPENSED' ? `Indent ${indent.indentNumber} has already been dispensed.` : `Indent ${indent.indentNumber} was withdrawn by the ward.`);
    if (indent.status !== 'REQUESTED') throw notOpen(indent.status);
    assertVersion('ward indent', indent, input.version);

    const asked = new Map(indent.lines.map((l) => [l.id, l]));
    const perLine = new Map<string, number>();
    for (const item of input.items) {
      const line = asked.get(item.indentLineId);
      if (!line) throw businessRule('INVALID_INDENT_LINE', 'A dispensed line does not belong to this indent.');
      const total = (perLine.get(line.id) ?? 0) + item.quantity;
      if (total > line.quantity) throw businessRule('OVER_INDENT', `The ward asked for ${line.quantity} of ${line.medicine.name}. Give at most that.`);
      perLine.set(line.id, total);
    }

    const admission = await ipdService.admissionBrief(ctx, indent.admissionId);
    if (admission.status !== 'ADMITTED' || !admission.billId) {
      throw businessRule('ADMISSION_NOT_ACTIVE', 'This patient has been discharged. Withdraw the indent; medicines to take home are sold at the counter.');
    }
    const billId = admission.billId;
    const [{ date: today }, allergies] = await Promise.all([hospitalToday(ctx), patientsService.allergies(ctx, indent.patientId)]);

    return prisma.$transaction(async (tx) => {
      const saleId = randomUUID();
      const claimed = await repo.claimIndent(id, input.version, { status: 'DISPENSED', saleId, dispensedAt: new Date(), dispensedBy: ctx.user.id, updatedBy: ctx.user.id }, tx);
      if (!claimed) {
        const now = await repo.findIndentById(ctx.user.branchId, id, tx);
        if (now && now.status !== 'REQUESTED') throw notOpen(now.status);
        throw staleRecord('ward indent', now?.version);
      }

      const items: SaleItem[] = [];
      for (const [lineId, quantity] of perLine) {
        const line = asked.get(lineId)!;
        const batches = await repo.findAvailableBatchesForMedicine(ctx.user.branchId, line.medicineId, today, tx);
        const takes = allocateFirstExpiry(batches, quantity);
        if (!takes) {
          const inDate = batches.reduce((sum, b) => sum + b.quantity, 0);
          throw businessRule('INSUFFICIENT_STOCK', `Not enough ${line.medicine.name} in date: ${inDate} left, ${quantity} asked for. Give less, or receive more stock first.`);
        }
        items.push(...takes.map((t) => ({ medicineId: line.medicineId, batchId: t.batchId, quantity: t.quantity })));
      }

      const saleNumber = await settingsService.nextId(ctx, 'pharmacy_sale', tx);
      const lines = await sellLines(
        ctx,
        items,
        {
          allergies,
          allergyOverrideReason: input.allergyOverrideReason,
          movementType: 'DISPENSE',
          referenceId: saleId,
          referenceNumber: saleNumber,
          note: `Ward indent ${indent.indentNumber}`,
          patientId: indent.patientId,
          prescriber: { name: input.prescriberName, registrationNumber: input.prescriberRegistrationNumber },
        },
        tx,
      );
      const billed = await billingService.changeRunningBill(
        ctx,
        billId,
        {
          summary: `Added medicines from ward indent ${indent.indentNumber} (${saleNumber})`,
          add: lines.billItems.map((b) => ({
            code: b.code,
            name: b.name,
            quantity: b.quantity,
            unitPriceMinor: b.unitPriceMinor,
            tax: b.taxName ? { name: b.taxName, rateBasisPoints: b.taxRateBasisPoints } : null,
            hsnSac: b.hsnSac,
            category: b.wardCategory,
          })),
        },
        tx,
      );
      if (!billed) throw businessRule('BILL_NOT_DRAFT', 'The inpatient bill is already final, so nothing more can be added to it. Ask the billing desk.');

      await repo.createSale(
        {
          ...scope(ctx),
          ...stamp(ctx),
          id: saleId,
          saleNumber,
          patientId: indent.patientId,
          billId,
          status: 'COMPLETED',
          subtotalMinor: lines.subtotalMinor,
          taxMinor: lines.taxMinor,
          totalMinor: lines.totalMinor,
          note: `Ward indent ${indent.indentNumber}${input.note ? `: ${input.note}` : ''}`,
        },
        lines.saleLines,
        tx,
      );
      for (const [lineId, quantity] of perLine) await repo.setIndentLineDispensed(lineId, quantity, tx);

      await auditService.record(
        ctx,
        {
          action: 'update',
          entity: 'pharmacy_indent',
          entityId: indent.id,
          patientId: indent.patientId,
          summary: `Dispensed ward indent ${indent.indentNumber} (${saleNumber}, ₹${(lines.totalMinor / 100).toFixed(2)} on the running bill)${allergyNote(lines.allergyWarnings, input.allergyOverrideReason)}`,
        },
        tx,
      );
      return this.indentDetail(ctx, (await repo.findIndentById(ctx.user.branchId, id, tx))!, tx);
    });
  },

  // The ward withdraws an indent the pharmacy has not dispensed yet.
  async cancelIndent(ctx: AuthedContext, id: string, input: CancelIndentBody) {
    const indent = await repo.findIndentById(ctx.user.branchId, id);
    if (!indent) throw notFound('Ward indent');
    if (indent.status !== 'REQUESTED') {
      throw businessRule(
        'INDENT_NOT_OPEN',
        indent.status === 'DISPENSED' ? `Indent ${indent.indentNumber} has already been dispensed. Return the medicines instead.` : `Indent ${indent.indentNumber} was already withdrawn.`,
      );
    }
    assertVersion('ward indent', indent, input.version);

    return prisma.$transaction(async (tx) => {
      const claimed = await repo.claimIndent(id, input.version, { status: 'CANCELLED', cancelledAt: new Date(), cancelledBy: ctx.user.id, cancelReason: input.reason, updatedBy: ctx.user.id }, tx);
      if (!claimed) throw staleRecord('ward indent');
      await auditService.record(
        ctx,
        { action: 'update', entity: 'pharmacy_indent', entityId: indent.id, patientId: indent.patientId, summary: `Withdrew ward indent ${indent.indentNumber}: ${input.reason}` },
        tx,
      );
      return this.indentDetail(ctx, (await repo.findIndentById(ctx.user.branchId, id, tx))!, tx);
    });
  },

};
