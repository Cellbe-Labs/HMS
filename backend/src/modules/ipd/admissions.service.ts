import { auditService } from '../../audit/index.ts';
import { businessRule, conflict } from '../../common/errors.ts';
import { publish } from '../../common/events.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { prisma, type Db } from '../../database/client.ts';
import { bedsService } from '../beds/index.ts';
import { billingService } from '../billing/index.ts';
import { patientsService } from '../patients/index.ts';
import { settingsService } from '../settings/index.ts';
import { staffService } from '../staff/index.ts';
export interface IpdAdmissionsSummaryResponse {
  admitted: number;
  discharged: number;
}

import { ipdRepository as repo } from './ipd.repository.ts';
import type {
  CreateIpdAdmissionInput,
  ListAdmissionsQuery,
  TransferIpdBedInput,
} from './ipd.schemas.ts';
import {
  admissionOrThrow,
  assertOpen,
  namesOfDoctors,
  resolveAdmittingDoctor,
  rupees,
  scope,
  stamp,
  type Admission,
} from './ipd.shared.ts';

export const admissionsService = {
  // ---- Admissions -----------------------------------------------------------

  // Admission, running bill, bed and advance deposit are saved in one transaction: if the bed was
  // just taken or the deposit fails, nothing is kept. One open admission per patient, checked
  // under a per-patient lock so two desks cannot both admit.
  async admit(ctx: AuthedContext, input: CreateIpdAdmissionInput) {
    const now = new Date();
    const admittedAt = input.admittedAt ?? now;
    // A minute of leeway for the desk clock; a backdated admission is entered after the fact
    // (night arrival written up in the morning), at most a week back.
    if (admittedAt.getTime() > now.getTime() + 60_000) {
      throw businessRule(
        'ADMITTED_IN_FUTURE',
        'The admission time is in the future. Enter when the patient came in.',
      );
    }
    if (admittedAt.getTime() < now.getTime() - 7 * 24 * 3600_000) {
      throw businessRule(
        'ADMITTED_TOO_EARLY',
        'The admission time is more than 7 days ago. Check the date.',
      );
    }
    const fromEmergency = input.source === 'EMERGENCY';
    if (fromEmergency && !input.sourceVisitId) {
      throw businessRule('EMERGENCY_CASE_REQUIRED', 'Choose the emergency case the patient is admitted from.', [
        { path: 'sourceVisitId', message: 'Choose the emergency case' },
      ]);
    }
    return prisma.$transaction(async (tx) => {
      await repo.lockPatient(input.patientId, tx);
      const existing = await repo.findOpenAdmissionForPatient(
        ctx.user.branchId,
        input.patientId,
        tx,
      );
      if (existing) {
        throw businessRule(
          'PATIENT_ALREADY_ADMITTED',
          `This patient is already admitted (${existing.admissionNumber}). Discharge them before admitting again.`,
        );
      }
      const patient = await patientsService.brief(ctx, input.patientId, tx);
      if (patient.deceasedAt)
        throw businessRule(
          'PATIENT_DECEASED',
          `${patient.fullName} (${patient.mrn}) is recorded as deceased and cannot be admitted.`,
        );
      const doctor = await resolveAdmittingDoctor(ctx, input.admittingDoctorId, tx);
      const admissionNumber = await settingsService.nextId(ctx, 'ipd_admission', tx);

      // The running bill: one open draft per admission. Room charges are added when it is finalised.
      const billId = await billingService.createRunningBill(
        ctx,
        { patientId: patient.id, note: `Inpatient stay ${admissionNumber}` },
        tx,
      );

      const admission = await repo.createAdmission(
        {
          ...scope(ctx),
          ...stamp(ctx),
          admissionNumber,
          patientId: patient.id,
          admittingDoctorId: doctor.id,
          departmentId: input.departmentId ?? null,
          source: input.source ?? 'DIRECT',
          sourceVisitId: input.sourceVisitId ?? null,
          reason: input.reason,
          bedId: input.bedId,
          billId,
          status: 'ADMITTED',
          admittedAt,
        },
        tx,
      );

      // A bed held for this patient's planned admission is used up and freed first, so the
      // admission can take it (or any other free bed).
      await bedsService.useReservationOnAdmit(
        ctx,
        { patientId: patient.id, admissionId: admission.id },
        tx,
      );
      await bedsService.assign(
        ctx,
        {
          bedId: input.bedId,
          admissionId: admission.id,
          patientId: patient.id,
          assignedAt: admittedAt,
        },
        tx,
      );
      const bed = (await bedsService.bedsBriefs(ctx.user.branchId, [input.bedId])).get(input.bedId);

      if (input.depositMinor && input.depositMinor > 0) {
        await billingService.takeDeposit(
          ctx,
          {
            patientId: patient.id,
            amountMinor: input.depositMinor,
            mode: input.depositMode ?? 'CASH',
            note: `Advance deposit for inpatient stay ${admissionNumber}`,
          },
          tx,
        );
      }

      await auditService.record(
        ctx,
        {
          action: 'create',
          entity: 'ipd_admission',
          entityId: admission.id,
          patientId: patient.id,
          summary: `Admitted ${patient.fullName} (${patient.mrn}) as ${admissionNumber}${input.depositMinor ? ` with a deposit of ${rupees(input.depositMinor)}` : ''}`,
        },
        tx,
      );

      // Inside the transaction: if a subscriber fails, the admission is not kept either.
      await publish(
        ctx,
        {
          name: 'IpdPatientAdmitted',
          admissionId: admission.id,
          patientId: patient.id,
          wardId: bed?.wardId ?? '',
          bedId: input.bedId,
          // Only a login can be notified.
          admittingDoctorId: doctor.login ? doctor.id : null,
          admissionNumber,
          emergencyCaseId: fromEmergency ? input.sourceVisitId : null,
          branchId: ctx.user.branchId,
          hospitalId: ctx.user.hospitalId,
        },
        tx,
      );

      return { data: await this.detail(ctx, await admissionOrThrow(ctx, admission.id, tx)) };
    });
  },

  async getAdmission(ctx: AuthedContext, id: string) {
    const admission = await admissionOrThrow(ctx, id);
    const data = await this.detail(ctx, admission);
    await auditService.record(ctx, {
      action: 'read',
      entity: 'ipd_admission',
      entityId: id,
      patientId: admission.patientId,
      summary: `Viewed admission ${admission.admissionNumber} of ${data.patientName} (${data.uhid})`,
    });
    return { data };
  },

  // For Pharmacy ward indents: the admission's patient, running bill and where the patient lies
  // now. The caller audits the read.
  async admissionBrief(ctx: AuthedContext, id: string, db: Db = prisma) {
    const admission = await admissionOrThrow(ctx, id, db);
    const bed = (await bedsService.bedsBriefs(ctx.user.branchId, [admission.bedId])).get(
      admission.bedId,
    );
    return {
      id: admission.id,
      admissionNumber: admission.admissionNumber,
      patientId: admission.patientId,
      billId: admission.billId,
      status: admission.status,
      wardName: bed?.wardName ?? 'Ward',
      bedCode: bed?.code ?? 'Bed',
    };
  },

  // For the front desk enquiry: where an admitted patient lies now (no clinical detail). The
  // caller audits the read. Null when the patient is not admitted.
  async currentLocation(ctx: AuthedContext, patientId: string) {
    const admission = await repo.findOpenAdmissionForPatient(ctx.user.branchId, patientId);
    if (!admission) return null;
    const [bed, doctors] = await Promise.all([
      bedsService
        .bedsBriefs(ctx.user.branchId, [admission.bedId])
        .then((m) => m.get(admission.bedId)),
      namesOfDoctors(ctx, [admission.admittingDoctorId]),
    ]);
    return {
      admissionId: admission.id,
      admissionNumber: admission.admissionNumber,
      wardName: bed?.wardName ?? 'Ward',
      roomName: bed?.roomName ?? null,
      bedCode: bed?.code ?? 'Bed',
      doctorName: doctors.get(admission.admittingDoctorId) ?? null,
      admittedAt: admission.admittedAt.toISOString(),
    };
  },

  // For visitor passes: is this patient admitted right now?
  async openAdmissionId(ctx: AuthedContext, patientId: string, db: Db = prisma) {
    return (await repo.findOpenAdmissionForPatient(ctx.user.branchId, patientId, db))?.id ?? null;
  },

  // The staff id of the doctor an admitted patient is under, for orders placed without naming
  // one. Null when the patient is not admitted.
  async admittingDoctorStaffId(ctx: AuthedContext, patientId: string, db: Db = prisma) {
    const admission = await repo.findOpenAdmissionForPatient(ctx.user.branchId, patientId, db);
    if (!admission) return null;
    // Stored as the doctor's login, or as the staff id when they have none.
    return (await staffService.staffIdForUser(ctx, admission.admittingDoctorId, db)) ?? admission.admittingDoctorId;
  },

  // For the bills list and bill page: what each running stay costs so far, room charges included
  // and the deposit taken off, the same figures the discharge screen shows. Keyed by bill id.
  async runningStayTotals(ctx: AuthedContext, billIds: string[]) {
    const totals = new Map<string, { totalMinor: number; dueMinor: number }>();
    const add = async (billId: string) => {
      const admission = await repo.findByBill(ctx.user.branchId, billId);
      if (!admission || admission.dischargedAt) return;
      const [bill, rooms, deposit] = await Promise.all([
        billingService.runningBill(ctx, billId),
        bedsService.chargeableDays(ctx, admission.id, new Date()),
        billingService.depositBalance(ctx, admission.patientId),
      ]);
      const totalMinor = bill.items.filter((i) => i.category !== 'ROOM').reduce((sum, i) => sum + i.totalMinor, 0) + rooms.totalMinor;
      totals.set(billId, { totalMinor, dueMinor: Math.max(0, totalMinor - deposit) });
    };
    // A few at a time: each stay takes several round trips, and the pool is small.
    for (let i = 0; i < billIds.length; i += 3) await Promise.all(billIds.slice(i, i + 3).map(add));
    return totals;
  },

  // For radiology, OT and blood bank: the running bill of the patient's open admission, to charge
  // inside the caller's transaction. Null when the patient is not admitted (or the stay has no bill).
  async runningBillFor(ctx: AuthedContext, patientId: string, db: Db = prisma) {
    const admission = await repo.findOpenAdmissionForPatient(ctx.user.branchId, patientId, db);
    if (!admission?.billId) return null;
    return {
      admissionId: admission.id,
      admissionNumber: admission.admissionNumber,
      billId: admission.billId,
    };
  },

  async detail(ctx: AuthedContext, admission: Admission) {
    const [patientMap, doctorNames, bedMap, departmentNames] = await Promise.all([
      patientsService.briefs(ctx, [admission.patientId]),
      namesOfDoctors(ctx, [admission.admittingDoctorId]),
      bedsService.bedsBriefs(ctx.user.branchId, [admission.bedId]),
      admission.departmentId
        ? settingsService.departmentNames(ctx, [admission.departmentId])
        : new Map<string, string>(),
    ]);
    const patient = patientMap.get(admission.patientId);
    const bed = bedMap.get(admission.bedId);
    // Reception and billing see where the patient lies, not the clinical content.
    const clinical = ctx.user.permissions.has('ipd.clinical.read');
    const summary = clinical ? admission.dischargeSummary : null;

    return {
      id: admission.id,
      admissionNumber: admission.admissionNumber,
      patientId: admission.patientId,
      patientName: patient?.fullName ?? 'Unknown patient',
      uhid: patient?.mrn ?? '',
      gender: patient?.gender ?? null,
      age: null,
      admittingDoctorId: admission.admittingDoctorId,
      admittingDoctorName: doctorNames.get(admission.admittingDoctorId) ?? 'Doctor',
      departmentId: admission.departmentId,
      departmentName: admission.departmentId
        ? (departmentNames.get(admission.departmentId) ?? null)
        : null,
      source: admission.source,
      sourceVisitId: admission.sourceVisitId,
      bedId: admission.bedId,
      bedCode: bed?.code ?? 'Bed',
      wardName: bed?.wardName ?? 'Ward',
      bedType: bed?.bedType,
      roomName: bed?.roomName ?? 'Room',
      status: admission.status,
      reason: admission.reason,
      billId: admission.billId,
      admittedAt: admission.admittedAt.toISOString(),
      dischargedAt: admission.dischargedAt?.toISOString() ?? null,
      dischargeReason: admission.dischargeReason,
      dischargeDisposition: admission.dischargeDisposition ?? null,
      referralTo: admission.referralTo ?? null,
      dispositionNote: admission.dispositionNote ?? null,
      notesCount: clinical ? (admission._count?.notes ?? 0) : 0,
      medicationsCount: clinical ? (admission._count?.medicationOrders ?? 0) : 0,
      version: admission.version,
      // Billing and reception clear a discharge without reading it: only whether it is complete.
      summaryCheck: {
        signed: Boolean(admission.dischargeSummary),
        hasMedicines: Boolean(admission.dischargeSummary?.medicinesAdvice?.trim()),
        hasFollowUp: Boolean(admission.dischargeSummary?.followUpAdvice?.trim()),
      },
      dischargeSummary: summary
        ? {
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
          }
        : undefined,
    };
  },

  async admissionsSummary(ctx: AuthedContext): Promise<{ data: IpdAdmissionsSummaryResponse }> {
    const groups = await repo.countsByStatus(ctx.user.branchId);
    const n = (status: string) => groups.find((g) => g.status === status)?._count._all ?? 0;
    return { data: { admitted: n('ADMITTED'), discharged: n('DISCHARGED') } };
  },

  async listAdmissions(ctx: AuthedContext, query: ListAdmissionsQuery) {
    // Staff search by the patient's name, MRN or phone as well as the admission number.
    const matches = query.search
      ? await patientsService.search(ctx, {
          search: query.search,
          page: 1,
          pageSize: 50,
          sort: undefined,
        })
      : null;
    const { total, data } = await repo.listAdmissions(
      ctx.user.branchId,
      query,
      matches ? matches.data.map((p) => p.id) : null,
    );

    const [patientMap, doctorMap, bedMap] = await Promise.all([
      patientsService.briefs(
        ctx,
        data.map((a) => a.patientId),
      ),
      namesOfDoctors(
        ctx,
        data.map((a) => a.admittingDoctorId),
      ),
      bedsService.bedsBriefs(ctx.user.branchId, [...new Set(data.map((a) => a.bedId))]),
    ]);

    if (query.patientId) {
      await auditService.record(ctx, {
        action: 'read',
        entity: 'ipd_admission',
        entityId: query.patientId,
        patientId: query.patientId,
        summary: 'Viewed the admissions of a patient',
      });
    }

    return {
      data: data.map((a) => {
        const patient = patientMap.get(a.patientId);
        const bed = bedMap.get(a.bedId);
        return {
          id: a.id,
          admissionNumber: a.admissionNumber,
          patientId: a.patientId,
          patientName: patient?.fullName ?? 'Unknown patient',
          uhid: patient?.mrn ?? '',
          gender: patient?.gender ?? null,
          age: null,
          admittingDoctorId: a.admittingDoctorId,
          admittingDoctorName: doctorMap.get(a.admittingDoctorId) ?? 'Doctor',
          bedId: a.bedId,
          bedCode: bed?.code ?? 'Bed',
          wardName: bed?.wardName ?? 'Ward',
          roomName: bed?.roomName ?? 'Room',
          status: a.status,
          reason: a.reason,
          admittedAt: a.admittedAt.toISOString(),
          dischargedAt: a.dischargedAt?.toISOString() ?? null,
        };
      }),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  },

  // Closes the old bed assignment and opens the new one in one transaction. The admission moves
  // only if it is still in the bed the user saw, so two transfers at once cannot both win.
  async transferBed(ctx: AuthedContext, id: string, input: TransferIpdBedInput) {
    return prisma.$transaction(async (tx) => {
      const admission = await admissionOrThrow(ctx, id, tx);
      assertOpen(admission, 'A transfer');
      if (admission.bedId === input.toBedId) {
        throw businessRule('SAME_BED', 'The patient is already in this bed.');
      }

      if (
        !(await repo.moveBed(
          ctx.user.branchId,
          id,
          admission.bedId,
          input.toBedId,
          ctx.user.id,
          tx,
        ))
      ) {
        throw conflict(
          'This patient was moved or discharged by someone else. Reload and try again.',
        );
      }
      await bedsService.transfer(
        ctx,
        {
          fromBedId: admission.bedId,
          toBedId: input.toBedId,
          admissionId: admission.id,
          patientId: admission.patientId,
          notes: input.notes,
        },
        tx,
      );

      const beds = await bedsService.bedsBriefs(ctx.user.branchId, [
        admission.bedId,
        input.toBedId,
      ]);
      await auditService.record(
        ctx,
        {
          action: 'update',
          entity: 'ipd_admission',
          entityId: id,
          patientId: admission.patientId,
          summary: `Transferred admission ${admission.admissionNumber} from bed ${beds.get(admission.bedId)?.code ?? admission.bedId} to ${beds.get(input.toBedId)?.code ?? input.toBedId}`,
          changes: { bedId: { from: admission.bedId, to: input.toBedId } },
        },
        tx,
      );

      return { data: await this.detail(ctx, await admissionOrThrow(ctx, id, tx)) };
    });
  },

  // ---- For reports (read-only counts and links, no patient data) ----------------------------

  async countMovements(ctx: AuthedContext, range: { start: Date; end: Date }) {
    return repo.countMovements(ctx.user.branchId, range);
  },

  async dischargedWithBill(ctx: AuthedContext, range: { start: Date; end: Date }, take: number) {
    return repo.dischargedWithBill(ctx.user.branchId, range, take);
  },

  // The stay behind a bill, for the bill print and detail: doctor, department and dates. Null when the bill is not a stay bill.
  async stayForBill(ctx: AuthedContext, billId: string) {
    const a = await repo.findByBill(ctx.user.branchId, billId);
    if (!a) return null;
    const [doctors, departments] = await Promise.all([
      namesOfDoctors(ctx, [a.admittingDoctorId]),
      a.departmentId ? settingsService.departmentNames(ctx, [a.departmentId]) : Promise.resolve(new Map<string, string>()),
    ]);
    return {
      admissionNumber: a.admissionNumber,
      doctorName: doctors.get(a.admittingDoctorId) ?? null,
      departmentName: a.departmentId ? (departments.get(a.departmentId) ?? null) : null,
      admittedAt: a.admittedAt,
      dischargedAt: a.dischargedAt,
    };
  },

  async billLinks(ctx: AuthedContext, billIds: string[]) {
    return billIds.length > 0 ? repo.billLinks(ctx.user.branchId, billIds) : [];
  },
};
