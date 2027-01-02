import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeCtx } from '../../test/context.ts';
import { mockDbModule, tx } from '../../test/mock-db.ts';

vi.mock('../../database/client.ts', () => mockDbModule());
vi.mock('./ipd.repository.ts');
vi.mock('../../common/events.ts', () => ({ publish: vi.fn() }));
vi.mock('../beds/index.ts');
vi.mock('../billing/index.ts');
vi.mock('../patients/index.ts');
vi.mock('../../audit/index.ts');
vi.mock('../settings/index.ts');
vi.mock('../auth/index.ts', () => ({
  usersService: { names: vi.fn(async () => new Map([['doc-1', 'Dr. Rao']])) },
}));

vi.mock('../staff/index.ts', () => ({
  staffService: {
    isDoctorLogin: vi.fn(async () => true),
    activeDoctor: vi.fn(async () => null),
    names: vi.fn(async () => new Map()),
  },
}));

import { auditService } from '../../audit/index.ts';
import { publish } from '../../common/events.ts';
import { bedsService } from '../beds/index.ts';
import { billingService, headTotals, payableSummary } from '../billing/index.ts';
import * as billHeads from '../billing/bill-heads.ts';
import { patientsService } from '../patients/index.ts';
import { settingsService } from '../settings/index.ts';
import { ipdRepository as repo } from './ipd.repository.ts';
import { ipdService } from './ipd.service.ts';
import { staffService } from '../staff/index.ts';

const ctx = makeCtx(['ipd.read', 'ipd.admit', 'ipd.discharge.clear']);

const summary = {
  id: 'sum-1',
  admissionId: 'adm-1',
  finalDiagnosis: 'Pneumonia',
  treatmentGiven: 'IV antibiotics',
  conditionAtDischarge: 'Stable',
  followUpAdvice: null,
  medicinesAdvice: null,
  signedBy: 'doc-1',
  signedByName: 'Dr. Rao',
  signedAt: new Date('2026-11-05T05:00:00Z'),
};

function admission(over: Record<string, unknown> = {}) {
  return {
    id: 'adm-1',
    hospitalId: ctx.user.hospitalId,
    branchId: ctx.user.branchId,
    admissionNumber: 'IPD-000001',
    patientId: 'pat-1',
    admittingDoctorId: 'doc-1',
    departmentId: null,
    source: 'DIRECT',
    sourceVisitId: null,
    reason: 'Fever',
    bedId: 'bed-1',
    billId: 'bill-1',
    status: 'ADMITTED',
    admittedAt: new Date('2026-11-01T05:00:00Z'),
    dischargedAt: null,
    dischargedBy: null,
    dischargeReason: null,
    version: 3,
    dischargeSummary: summary,
    _count: { notes: 0, medicationOrders: 0 },
    ...over,
  } as any;
}

function bill(over: Record<string, unknown> = {}) {
  return {
    id: 'bill-1',
    patientId: 'pat-1',
    billNumber: 'BILL-1',
    status: 'FINAL',
    items: [],
    subtotalMinor: 500_000,
    discountMinor: 0,
    taxMinor: 0,
    totalMinor: 500_000,
    paidMinor: 500_000,
    dueMinor: 0,
    depositAppliedMinor: 200_000,
    version: 2,
    ...over,
  } as any;
}

const rooms = {
  lines: [
    {
      bedId: 'bed-1',
      bedCode: 'G-01',
      bedType: 'GENERAL',
      wardName: 'General',
      from: '2026-11-01',
      to: '2026-11-04',
      days: 4,
      dailyRateMinor: 100_000,
      taxPercent: 0,
      tariffMissing: false,
      amountMinor: 400_000,
    },
  ],
  totalDays: 4,
  totalMinor: 400_000,
} as any;

beforeEach(() => {
  // The bill-head helpers are pure: run the real ones under the auto-mock.
  vi.mocked(headTotals).mockImplementation(billHeads.headTotals);
  vi.mocked(payableSummary).mockImplementation(billHeads.payableSummary);
  vi.clearAllMocks();
  vi.mocked(patientsService.brief).mockResolvedValue({
    id: 'pat-1',
    mrn: 'MRN-1',
    fullName: 'Asha Patel',
  } as any);
  vi.mocked(patientsService.briefs).mockResolvedValue(
    new Map([['pat-1', { id: 'pat-1', mrn: 'MRN-1', fullName: 'Asha Patel' }]]) as any,
  );
  vi.mocked(bedsService.bedsBriefs).mockResolvedValue(
    new Map([
      ['bed-1', { code: 'G-01', wardId: 'ward-1', wardName: 'General', roomName: 'R1' }],
    ]) as any,
  );
  vi.mocked(bedsService.chargeableDays).mockResolvedValue(rooms);
  vi.mocked(settingsService.nextId).mockResolvedValue('IPD-000001');
  vi.mocked(billingService.createRunningBill).mockResolvedValue('bill-1');
  vi.mocked(billingService.unpaidBillsForPatient).mockResolvedValue([]);
  vi.mocked(billingService.draftBillsForPatient).mockResolvedValue([]);
  vi.mocked(repo.createAdmission).mockResolvedValue(admission());
  vi.mocked(repo.findAdmissionById).mockResolvedValue(admission());
  vi.mocked(repo.claimOpenAdmission).mockResolvedValue(true);
});

const admitInput = {
  patientId: 'pat-1',
  admittingDoctorId: 'doc-1',
  bedId: 'bed-1',
  reason: 'Fever',
  depositMinor: 200_000,
  depositMode: 'CASH' as const,
};

describe('admission', () => {
  it('refuses a second open admission, checked under the patient lock', async () => {
    vi.mocked(repo.findOpenAdmissionForPatient).mockResolvedValueOnce({
      id: 'adm-old',
      admissionNumber: 'IPD-000009',
    } as any);

    await expect(ipdService.admit(ctx, admitInput)).rejects.toMatchObject({
      code: 'PATIENT_ALREADY_ADMITTED',
    });
    expect(repo.lockPatient).toHaveBeenCalledWith('pat-1', tx);
    expect(repo.findOpenAdmissionForPatient).toHaveBeenCalledWith(ctx.user.branchId, 'pat-1', tx);
    expect(vi.mocked(repo.lockPatient).mock.invocationCallOrder[0]!).toBeLessThan(
      vi.mocked(repo.findOpenAdmissionForPatient).mock.invocationCallOrder[0]!,
    );
    expect(repo.createAdmission).not.toHaveBeenCalled();
  });

  it('refuses to admit a patient recorded as deceased', async () => {
    vi.mocked(repo.findOpenAdmissionForPatient).mockResolvedValueOnce(null);
    vi.mocked(patientsService.brief).mockResolvedValueOnce({
      id: 'pat-1',
      mrn: 'MRN-1',
      fullName: 'Asha Patel',
      deceasedAt: new Date(),
    } as any);
    await expect(ipdService.admit(ctx, admitInput)).rejects.toMatchObject({
      code: 'PATIENT_DECEASED',
    });
    expect(repo.createAdmission).not.toHaveBeenCalled();
    expect(billingService.createRunningBill).not.toHaveBeenCalled();
  });

  it('saves admission, running bill, bed and deposit in one transaction', async () => {
    vi.mocked(repo.findOpenAdmissionForPatient).mockResolvedValueOnce(null);

    const res = await ipdService.admit(ctx, admitInput);

    expect(res.data.admissionNumber).toBe('IPD-000001');
    expect(billingService.createRunningBill).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ patientId: 'pat-1' }),
      tx,
    );
    expect(repo.createAdmission).toHaveBeenCalledWith(
      expect.objectContaining({ billId: 'bill-1', bedId: 'bed-1' }),
      tx,
    );
    expect(bedsService.assign).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ bedId: 'bed-1', admissionId: 'adm-1' }),
      tx,
    );
    expect(billingService.takeDeposit).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ amountMinor: 200_000, mode: 'CASH' }),
      tx,
    );
  });

  it('backdates the admission and the bed to the time entered, and refuses a time in the future', async () => {
    vi.mocked(repo.findOpenAdmissionForPatient).mockResolvedValue(null);
    const at = new Date(Date.now() - 3 * 3600_000);
    await ipdService.admit(ctx, { ...admitInput, admittedAt: at });
    expect(repo.createAdmission).toHaveBeenCalledWith(
      expect.objectContaining({ admittedAt: at }),
      tx,
    );
    expect(bedsService.assign).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ assignedAt: at }),
      tx,
    );

    vi.mocked(repo.createAdmission).mockClear();
    await expect(
      ipdService.admit(ctx, { ...admitInput, admittedAt: new Date(Date.now() + 3600_000) }),
    ).rejects.toMatchObject({ code: 'ADMITTED_IN_FUTURE' });
    await expect(
      ipdService.admit(ctx, {
        ...admitInput,
        admittedAt: new Date(Date.now() - 8 * 24 * 3600_000),
      }),
    ).rejects.toMatchObject({ code: 'ADMITTED_TOO_EARLY' });
    expect(repo.createAdmission).not.toHaveBeenCalled();
  });

  it("uses up the patient's bed reservation before taking the bed, in the same transaction", async () => {
    vi.mocked(repo.findOpenAdmissionForPatient).mockResolvedValueOnce(null);

    await ipdService.admit(ctx, admitInput);

    expect(bedsService.useReservationOnAdmit).toHaveBeenCalledWith(
      ctx,
      { patientId: 'pat-1', admissionId: 'adm-1' },
      tx,
    );
    expect(vi.mocked(bedsService.useReservationOnAdmit).mock.invocationCallOrder[0]!).toBeLessThan(
      vi.mocked(bedsService.assign).mock.invocationCallOrder[0]!,
    );
  });

  it('publishes IpdPatientAdmitted inside the admission transaction', async () => {
    vi.mocked(repo.findOpenAdmissionForPatient).mockResolvedValueOnce(null);

    await ipdService.admit(ctx, admitInput);

    expect(publish).toHaveBeenCalledWith(
      ctx,
      {
        name: 'IpdPatientAdmitted',
        admissionNumber: 'IPD-000001',
        emergencyCaseId: null,
        admissionId: 'adm-1',
        patientId: 'pat-1',
        wardId: 'ward-1',
        bedId: 'bed-1',
        admittingDoctorId: 'doc-1',
        branchId: ctx.user.branchId,
        hospitalId: ctx.user.hospitalId,
      },
      tx,
    );
  });

  it('rolls back as a whole: a bed taken by another desk stops the deposit and fails the admission', async () => {
    vi.mocked(repo.findOpenAdmissionForPatient).mockResolvedValueOnce(null);
    vi.mocked(bedsService.assign).mockRejectedValueOnce(new Error('This bed is no longer free'));

    await expect(ipdService.admit(ctx, admitInput)).rejects.toThrow('no longer free');
    expect(billingService.takeDeposit).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
    // The admission row was written in the same transaction, so the failure undoes it.
    expect(repo.createAdmission).toHaveBeenCalledWith(expect.anything(), tx);
  });

  it('audits every read of an admission with the patient', async () => {
    await ipdService.getAdmission(ctx, 'adm-1');
    expect(auditService.record).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ action: 'read', patientId: 'pat-1' }),
    );
  });
});

describe('transfer', () => {
  it('moves the admission and the bed assignment in one transaction', async () => {
    vi.mocked(repo.moveBed).mockResolvedValueOnce(true);

    await ipdService.transferBed(ctx, 'adm-1', { toBedId: 'bed-2' });

    expect(repo.moveBed).toHaveBeenCalledWith(
      ctx.user.branchId,
      'adm-1',
      'bed-1',
      'bed-2',
      ctx.user.id,
      tx,
    );
    expect(bedsService.transfer).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ fromBedId: 'bed-1', toBedId: 'bed-2' }),
      tx,
    );
  });

  it('refuses when someone else moved the patient first', async () => {
    vi.mocked(repo.moveBed).mockResolvedValueOnce(false);

    await expect(ipdService.transferBed(ctx, 'adm-1', { toBedId: 'bed-2' })).rejects.toThrow(
      /moved or discharged/,
    );
    expect(bedsService.transfer).not.toHaveBeenCalled();
  });

  it('refuses a discharged patient', async () => {
    vi.mocked(repo.findAdmissionById).mockResolvedValueOnce(admission({ status: 'DISCHARGED' }));
    await expect(ipdService.transferBed(ctx, 'adm-1', { toBedId: 'bed-2' })).rejects.toMatchObject({
      code: 'ADMISSION_NOT_ACTIVE',
    });
  });
});

describe('notes', () => {
  const note = {
    id: 'note-1',
    admissionId: 'adm-1',
    kind: 'PROGRESS',
    note: 'Stable',
    authorId: 'u',
    authorName: 'N',
    isEnteredInError: false,
    errorReason: null,
    createdAt: new Date(),
  } as any;

  it('marks a note entered in error with the reason, never editing its text', async () => {
    vi.mocked(repo.findNoteById).mockResolvedValueOnce(note);
    vi.mocked(repo.markNoteInError).mockResolvedValueOnce(true);

    const res = await ipdService.markNoteError(ctx, 'adm-1', 'note-1', { reason: 'Wrong patient' });

    expect(res.data).toMatchObject({
      isEnteredInError: true,
      errorReason: 'Wrong patient',
      note: 'Stable',
    });
    expect(repo.markNoteInError).toHaveBeenCalledWith('note-1', 'Wrong patient', ctx.user.id, tx);
    expect(auditService.record).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ entity: 'ipd_note', patientId: 'pat-1' }),
      tx,
    );
  });

  it('refuses to mark a note twice, even when two people try at once', async () => {
    vi.mocked(repo.findNoteById).mockResolvedValueOnce({ ...note, isEnteredInError: true });
    await expect(
      ipdService.markNoteError(ctx, 'adm-1', 'note-1', { reason: 'x' }),
    ).rejects.toMatchObject({ code: 'ALREADY_MARKED_ERROR' });

    vi.mocked(repo.findNoteById).mockResolvedValueOnce(note);
    vi.mocked(repo.markNoteInError).mockResolvedValueOnce(false);
    await expect(
      ipdService.markNoteError(ctx, 'adm-1', 'note-1', { reason: 'x' }),
    ).rejects.toMatchObject({ code: 'ALREADY_MARKED_ERROR' });
  });

  it('refuses a note of another admission', async () => {
    vi.mocked(repo.findNoteById).mockResolvedValueOnce({ ...note, admissionId: 'adm-2' });
    await expect(
      ipdService.markNoteError(ctx, 'adm-1', 'note-1', { reason: 'x' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('refuses a new note once the patient is discharged', async () => {
    vi.mocked(repo.findAdmissionById).mockResolvedValueOnce(admission({ status: 'DISCHARGED' }));
    await expect(ipdService.addNote(ctx, 'adm-1', { kind: 'PROGRESS', note: 'Late', chargeQuantity: 1 })).rejects.toMatchObject({ code: 'ADMISSION_NOT_ACTIVE' });
    expect(repo.createNote).not.toHaveBeenCalled();
  });

  it('puts a round note with a service on the running bill, and a plain note does not', async () => {
    vi.mocked(repo.createNote).mockResolvedValue({ id: 'n-1', admissionId: 'adm-1', kind: 'ROUND', note: 'Seen', authorId: 'u', authorName: 'Dr', isEnteredInError: false, errorReason: null, createdAt: new Date() } as any);
    vi.mocked(billingService.addCharge).mockClear();
    await ipdService.addNote(ctx, 'adm-1', { kind: 'ROUND', note: 'Seen', chargeServiceId: '0190a000-0000-7000-8000-000000000001', chargeQuantity: 1 });
    expect(billingService.addCharge).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ admissionId: 'adm-1', serviceId: '0190a000-0000-7000-8000-000000000001', quantity: 1, source: 'IPD' }),
      expect.anything(),
    );
    vi.mocked(billingService.addCharge).mockClear();
    await ipdService.addNote(ctx, 'adm-1', { kind: 'PROGRESS', note: 'Fine', chargeQuantity: 1 });
    expect(billingService.addCharge).not.toHaveBeenCalled();
  });

  it('audits reading the notes', async () => {
    vi.mocked(repo.listNotes).mockResolvedValueOnce([]);
    await ipdService.listNotes(ctx, 'adm-1');
    expect(auditService.record).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ action: 'read', patientId: 'pat-1' }),
      expect.anything(),
    );
  });
});

describe('medication chart', () => {
  const order = {
    id: 'ord-1',
    admissionId: 'adm-1',
    medicine: 'Paracetamol',
    isStopped: false,
    orderedBy: 'doc-1',
    doses: [],
  } as any;
  const dueTime = new Date('2026-11-02T08:00:00Z');
  const doseRow = (over: Record<string, unknown> = {}) =>
    ({
      id: 'dose-1',
      orderId: 'ord-1',
      admissionId: 'adm-1',
      dueTime,
      status: 'GIVEN',
      givenAt: new Date(),
      givenBy: ctx.user.id,
      givenByName: ctx.user.name,
      notes: null,
      isEnteredInError: false,
      errorReason: null,
      ...over,
    }) as any;

  it('refuses an order the patient is allergic to', async () => {
    vi.mocked(patientsService.allergies).mockResolvedValueOnce(['Penicillin']);
    await expect(
      ipdService.orderMedication(ctx, 'adm-1', {
        medicine: 'Penicillin V',
        dose: '500 mg',
        frequency: 'TDS',
        startDate: '2026-11-02',
      }),
    ).rejects.toMatchObject({ code: 'ALLERGY_ALERT' });
    expect(repo.createMedicationOrder).not.toHaveBeenCalled();
  });

  it('orders a medicine without inventing a dose record', async () => {
    vi.mocked(patientsService.allergies).mockResolvedValueOnce(['Sulfa']);
    vi.mocked(repo.createMedicationOrder).mockResolvedValueOnce({
      ...order,
      dose: '500 mg',
      route: 'Oral',
      frequency: 'TDS',
      startDate: new Date('2026-11-02'),
      stopDate: null,
      createdAt: new Date(),
    });

    const res = await ipdService.orderMedication(ctx, 'adm-1', {
      medicine: 'Paracetamol',
      dose: '500 mg',
      frequency: 'TDS',
      startDate: '2026-11-02',
    });

    expect(res.data.doses).toEqual([]);
    expect(repo.createMedicationDose).not.toHaveBeenCalled();
  });

  it('records a given dose with who gave it and when', async () => {
    vi.mocked(repo.findMedicationOrderById).mockResolvedValueOnce(order);
    vi.mocked(repo.findLiveDose).mockResolvedValueOnce(null);
    vi.mocked(repo.createMedicationDose).mockResolvedValueOnce(doseRow());

    const res = await ipdService.recordMedicationDose(ctx, 'adm-1', 'ord-1', {
      dueTime,
      status: 'GIVEN',
    });

    expect(res.data.status).toBe('GIVEN');
    expect(repo.lockOrder).toHaveBeenCalledWith('ord-1', tx);
    expect(repo.createMedicationDose).toHaveBeenCalledWith(
      expect.objectContaining({ givenBy: ctx.user.id, givenAt: expect.any(Date) }),
      tx,
    );
  });

  it('needs a reason for a held or missed dose', async () => {
    vi.mocked(repo.findMedicationOrderById).mockResolvedValueOnce(order);
    await expect(
      ipdService.recordMedicationDose(ctx, 'adm-1', 'ord-1', { dueTime, status: 'HELD' }),
    ).rejects.toMatchObject({ code: 'DOSE_REASON_REQUIRED' });
  });

  it('refuses to chart the same dose twice', async () => {
    vi.mocked(repo.findMedicationOrderById).mockResolvedValueOnce(order);
    vi.mocked(repo.findLiveDose).mockResolvedValueOnce(doseRow());
    await expect(
      ipdService.recordMedicationDose(ctx, 'adm-1', 'ord-1', { dueTime, status: 'GIVEN' }),
    ).rejects.toMatchObject({ code: 'DOSE_ALREADY_RECORDED' });
    expect(repo.createMedicationDose).not.toHaveBeenCalled();
  });

  it('refuses a second given dose a moment later, although its time differs', async () => {
    vi.mocked(repo.findMedicationOrderById).mockResolvedValueOnce(order);
    vi.mocked(repo.findGivenSince).mockResolvedValueOnce({ ...doseRow(), givenAt: new Date() });
    await expect(
      ipdService.recordMedicationDose(ctx, 'adm-1', 'ord-1', { dueTime: new Date(), status: 'GIVEN' }),
    ).rejects.toMatchObject({ code: 'DOSE_ALREADY_RECORDED' });
    expect(repo.createMedicationDose).not.toHaveBeenCalled();
  });

  it('refuses doses on a stopped order or after discharge', async () => {
    vi.mocked(repo.findMedicationOrderById).mockResolvedValueOnce({ ...order, isStopped: true });
    await expect(
      ipdService.recordMedicationDose(ctx, 'adm-1', 'ord-1', { dueTime, status: 'GIVEN' }),
    ).rejects.toMatchObject({ code: 'ORDER_STOPPED' });

    vi.mocked(repo.findAdmissionById).mockResolvedValueOnce(admission({ status: 'DISCHARGED' }));
    await expect(
      ipdService.recordMedicationDose(ctx, 'adm-1', 'ord-1', { dueTime, status: 'GIVEN' }),
    ).rejects.toMatchObject({ code: 'ADMISSION_NOT_ACTIVE' });
  });

  it('marks a dose record entered in error with a reason, once', async () => {
    vi.mocked(repo.findMedicationDoseById).mockResolvedValueOnce(doseRow());
    vi.mocked(repo.markDoseInError).mockResolvedValueOnce(true);

    const res = await ipdService.markDoseError(ctx, 'adm-1', 'ord-1', 'dose-1', {
      reason: 'Charted on the wrong order',
    });
    expect(res.data).toMatchObject({
      isEnteredInError: true,
      errorReason: 'Charted on the wrong order',
      status: 'GIVEN',
    });
    expect(auditService.record).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ entity: 'ipd_medication_dose', patientId: 'pat-1' }),
      tx,
    );

    vi.mocked(repo.findMedicationDoseById).mockResolvedValueOnce(
      doseRow({ isEnteredInError: true }),
    );
    await expect(
      ipdService.markDoseError(ctx, 'adm-1', 'ord-1', 'dose-1', { reason: 'x' }),
    ).rejects.toMatchObject({ code: 'ALREADY_MARKED_ERROR' });
  });
});

describe('running bill', () => {
  it('shows tests and medicines on the bill, room charges so far and the real deposit', async () => {
    vi.mocked(billingService.runningBill).mockResolvedValueOnce(
      bill({
        status: 'DRAFT',
        billNumber: null,
        paidMinor: 0,
        dueMinor: 0,
        depositAppliedMinor: 0,
        items: [
          {
            id: 'i1',
            code: 'CBC',
            name: 'Complete blood count',
            category: 'LAB',
            quantity: 1,
            unitPriceMinor: 50_000,
            taxMinor: 0,
            totalMinor: 50_000,
          },
          {
            id: 'i2',
            code: 'ROOM-GENERAL',
            name: 'old room line',
            category: 'ROOM',
            quantity: 1,
            unitPriceMinor: 1,
            taxMinor: 0,
            totalMinor: 1,
          },
        ],
      }),
    );
    vi.mocked(billingService.depositBalance).mockResolvedValueOnce(300_000);

    const { data } = await ipdService.getRunningBill(ctx, 'adm-1');

    expect(data.items.map((i) => i.code)).toEqual(['CBC']);
    expect(data.itemsTotalMinor).toBe(50_000);
    expect(data.roomChargesTotalMinor).toBe(400_000);
    expect(data.estimatedTotalMinor).toBe(450_000);
    expect(data.depositBalanceMinor).toBe(300_000);
    expect(data.depositAppliedMinor).toBe(300_000);
    expect(data.balanceDueMinor).toBe(150_000);
    expect(auditService.record).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ action: 'read', patientId: 'pat-1' }),
      expect.anything(),
    );
  });

  it('groups the stay by bill head, room charges so far included, with the payer share and what the patient pays', async () => {
    vi.mocked(billingService.runningBill).mockResolvedValueOnce(
      bill({
        status: 'DRAFT',
        billNumber: null,
        paidMinor: 0,
        dueMinor: 0,
        depositAppliedMinor: 0,
        payerShareMinor: 0,
        creditedMinor: 0,
        items: [
          {
            id: 'i1',
            code: 'CBC',
            name: 'Complete blood count',
            category: 'LAB_TEST',
            quantity: 1,
            unitPriceMinor: 50_000,
            taxMinor: 0,
            totalMinor: 50_000,
          },
          {
            id: 'i2',
            code: 'NS',
            name: 'Normal saline',
            category: 'INJECTION_IV',
            quantity: 2,
            unitPriceMinor: 10_000,
            taxMinor: 1_000,
            totalMinor: 21_000,
          },
          {
            id: 'i3',
            code: 'PCM',
            name: 'Paracetamol',
            category: 'PHARMACY',
            quantity: 10,
            unitPriceMinor: 2_900,
            taxMinor: 0,
            totalMinor: 29_000,
          },
        ],
      }),
    );
    vi.mocked(billingService.depositBalance).mockResolvedValueOnce(300_000);
    vi.mocked(billingService.payerShareEstimate).mockResolvedValueOnce(250_000);

    const { data } = await ipdService.getRunningBill(ctx, 'adm-1');

    expect(data.heads.map((h) => [h.head, h.totalMinor])).toEqual([
      ['ROOM', 400_000],
      ['LAB', 50_000],
      ['PHARMACY', 29_000],
      ['INJECTION_IV', 21_000],
    ]);
    expect(data.heads.reduce((sum, h) => sum + h.totalMinor, 0)).toBe(data.estimatedTotalMinor);
    expect(billingService.payerShareEstimate).toHaveBeenCalledWith(
      ctx,
      'bill-1',
      500_000,
      expect.anything(),
    );
    expect(data.payable).toMatchObject({
      totalMinor: 500_000,
      payerShareMinor: 250_000,
      patientShareMinor: 250_000,
      depositAppliedMinor: 300_000,
      patientPayableMinor: 0,
    });
  });
});

describe('discharge', () => {
  it('needs the signed discharge summary', async () => {
    vi.mocked(repo.findAdmissionById).mockResolvedValue(admission({ dischargeSummary: null }));
    await expect(ipdService.discharge(ctx, 'adm-1', { version: 3 })).rejects.toMatchObject({
      code: 'DISCHARGE_SUMMARY_REQUIRED',
    });
    expect(bedsService.release).not.toHaveBeenCalled();
  });

  it('refuses a stale version, so two clicks cannot discharge twice', async () => {
    vi.mocked(repo.claimOpenAdmission).mockResolvedValueOnce(false);
    await expect(ipdService.discharge(ctx, 'adm-1', { version: 2 })).rejects.toMatchObject({
      code: 'STALE_RECORD',
    });

    vi.mocked(repo.claimOpenAdmission).mockResolvedValueOnce(false);
    vi.mocked(repo.findAdmissionById).mockResolvedValueOnce(admission({ status: 'DISCHARGED' }));
    await expect(ipdService.discharge(ctx, 'adm-1', { version: 3 })).rejects.toMatchObject({
      code: 'ALREADY_DISCHARGED',
    });
    expect(bedsService.release).not.toHaveBeenCalled();
  });

  it('finalises the bill with room charges and applies the deposit', async () => {
    vi.mocked(billingService.runningBill)
      .mockResolvedValueOnce(bill({ status: 'DRAFT', billNumber: null }))
      .mockResolvedValueOnce(bill());
    vi.mocked(billingService.finaliseRunningBill).mockResolvedValueOnce(
      bill({ paidMinor: 300_000, dueMinor: 200_000, depositAppliedMinor: 0 }),
    );
    vi.mocked(billingService.applyDeposit).mockResolvedValueOnce(200_000);

    await ipdService.discharge(ctx, 'adm-1', { version: 3 });

    expect(bedsService.chargeableDays).toHaveBeenCalledWith(ctx, 'adm-1', expect.any(Date), tx);
    expect(billingService.finaliseRunningBill).toHaveBeenCalledWith(
      ctx,
      'bill-1',
      [expect.objectContaining({ code: 'ROOM-GENERAL', quantity: 4, unitPriceMinor: 100_000 })],
      tx,
    );
    expect(billingService.applyDeposit).toHaveBeenCalledWith(ctx, 'bill-1', tx);
    expect(bedsService.release).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ bedId: 'bed-1', admissionId: 'adm-1' }),
      tx,
    );
    expect(repo.updateAdmission).toHaveBeenCalledWith(
      'adm-1',
      expect.objectContaining({ status: 'DISCHARGED', dischargeReason: null }),
      tx,
    );
  });

  it('refuses an unpaid balance without a reason, and keeps the bed', async () => {
    vi.mocked(billingService.runningBill).mockResolvedValue(
      bill({ paidMinor: 100_000, dueMinor: 400_000 }),
    );
    vi.mocked(billingService.applyDeposit).mockResolvedValueOnce(0);

    await expect(ipdService.discharge(ctx, 'adm-1', { version: 3 })).rejects.toMatchObject({
      code: 'UNPAID_BALANCE',
      details: expect.objectContaining({ dueMinor: 400_000 }),
    });
    expect(bedsService.release).not.toHaveBeenCalled();
    expect(repo.updateAdmission).not.toHaveBeenCalled();
  });

  describe('draft bills of the patient', () => {
    const draft = { id: 'bill-d1', source: 'OPD', note: 'OPD appointment a1', totalMinor: 110_000, createdAt: new Date() } as any;
    beforeEach(() => {
      vi.mocked(billingService.runningBill).mockResolvedValue(bill());
      vi.mocked(billingService.applyDeposit).mockResolvedValue(0);
      vi.mocked(billingService.draftBillsForPatient).mockResolvedValue([draft]);
    });

    it('lists them on the stay bill with their total, outside the balance due', async () => {
      const { data } = await ipdService.getRunningBill(ctx, 'adm-1');
      expect(data.draftBills).toHaveLength(1);
      expect(data.draftBillsMinor).toBe(110_000);
      expect(data.balanceDueMinor).toBe(0);
    });

    it('blocks discharge until each is finalised or cancelled, even with a reason', async () => {
      await expect(ipdService.discharge(ctx, 'adm-1', { version: 3, unpaidReason: 'Will pay later' })).rejects.toMatchObject({ code: 'DRAFT_BILLS_OPEN' });
      expect(bedsService.release).not.toHaveBeenCalled();
      expect(repo.updateAdmission).not.toHaveBeenCalled();
    });
  });

  describe('other unpaid bills of the patient', () => {
    const walkIn = { id: 'bill-9', billNumber: 'BILL-9', source: 'OPD', note: 'Lab order L1', dueMinor: 110_000, createdAt: new Date() } as any;
    beforeEach(() => {
      vi.mocked(billingService.runningBill).mockResolvedValue(bill());
      vi.mocked(billingService.applyDeposit).mockResolvedValue(0);
      vi.mocked(billingService.unpaidBillsForPatient).mockResolvedValue([walkIn]);
    });

    it('adds them to the balance due shown on the stay', async () => {
      const { data } = await ipdService.getRunningBill(ctx, 'adm-1');
      expect(data.otherUnpaidMinor).toBe(110_000);
      expect(data.stayBalanceDueMinor).toBe(0);
      expect(data.balanceDueMinor).toBe(110_000);
      expect(data.otherUnpaidBills[0]).toMatchObject({ billNumber: 'BILL-9', dueMinor: 110_000 });
    });

    it('blocks discharge without a reason, even when the stay bill is paid', async () => {
      await expect(ipdService.discharge(ctx, 'adm-1', { version: 3 })).rejects.toMatchObject({
        code: 'UNPAID_BALANCE',
        details: expect.objectContaining({ dueMinor: 110_000 }),
      });
      expect(bedsService.release).not.toHaveBeenCalled();
    });

    it('allows discharge with a reason and audits the bills', async () => {
      await ipdService.discharge(ctx, 'adm-1', { version: 3, unpaidReason: 'Family will pay tomorrow' });
      expect(repo.updateAdmission).toHaveBeenCalledWith(
        'adm-1',
        expect.objectContaining({ status: 'DISCHARGED', dischargeReason: 'Family will pay tomorrow' }),
        tx,
      );
      expect(auditService.record).toHaveBeenCalledWith(
        ctx,
        expect.objectContaining({ summary: expect.stringContaining('BILL-9') }),
        tx,
      );
    });
  });

  it('clears an unpaid balance with a recorded reason, audited, and releases the bed', async () => {
    vi.mocked(billingService.runningBill).mockResolvedValue(
      bill({ paidMinor: 100_000, dueMinor: 400_000 }),
    );
    vi.mocked(billingService.applyDeposit).mockResolvedValueOnce(0);

    await ipdService.discharge(ctx, 'adm-1', {
      version: 3,
      unpaidReason: 'Insurance claim pending',
      disposition: 'REFERRED_OUT',
      referralTo: 'AIIMS Trauma',
      dispositionNote: 'Ambulance transfer',
    });

    expect(bedsService.release).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ bedId: 'bed-1' }),
      tx,
    );
    expect(repo.updateAdmission).toHaveBeenCalledWith(
      'adm-1',
      expect.objectContaining({
        status: 'DISCHARGED',
        dischargeReason: 'Insurance claim pending',
        dischargeDisposition: 'REFERRED_OUT',
        referralTo: 'AIIMS Trauma',
        dispositionNote: 'Ambulance transfer',
      }),
      tx,
    );
    expect(auditService.record).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ summary: expect.stringContaining('Insurance claim pending') }),
      tx,
    );
  });

  it('uses a deposit taken after the bill was finalised', async () => {
    vi.mocked(billingService.runningBill)
      .mockResolvedValueOnce(bill({ paidMinor: 300_000, dueMinor: 200_000 }))
      .mockResolvedValueOnce(bill());
    vi.mocked(billingService.applyDeposit).mockResolvedValueOnce(200_000);

    await ipdService.discharge(ctx, 'adm-1', { version: 3 });

    expect(billingService.finaliseRunningBill).not.toHaveBeenCalled();
    expect(bedsService.release).toHaveBeenCalled();
  });

  it('lets only a doctor sign the discharge summary', async () => {
    vi.mocked(repo.findAdmissionById).mockResolvedValueOnce(admission());
    vi.mocked(staffService.isDoctorLogin).mockResolvedValueOnce(false);
    await expect(
      ipdService.saveDischargeSummary(ctx, 'adm-1', { finalDiagnosis: 'a', treatmentGiven: 'b', conditionAtDischarge: 'c' }),
    ).rejects.toMatchObject({ code: 'DOCTOR_MUST_SIGN' });
    expect(repo.upsertDischargeSummary).not.toHaveBeenCalled();
  });

  it('refuses to sign with medicines or follow-up blank', async () => {
    const base = { finalDiagnosis: 'a', treatmentGiven: 'b', conditionAtDischarge: 'c' };
    vi.mocked(repo.findAdmissionById).mockResolvedValue(admission());
    vi.mocked(staffService.isDoctorLogin).mockResolvedValue(true);
    await expect(
      ipdService.saveDischargeSummary(ctx, 'adm-1', { ...base, followUpAdvice: 'OPD in 7 days' }),
    ).rejects.toMatchObject({ code: 'DISCHARGE_MEDICINES_REQUIRED' });
    await expect(
      ipdService.saveDischargeSummary(ctx, 'adm-1', { ...base, noMedicinesNeeded: true, followUpAdvice: '  ' }),
    ).rejects.toMatchObject({ code: 'DISCHARGE_FOLLOWUP_REQUIRED' });
    expect(repo.upsertDischargeSummary).not.toHaveBeenCalled();
  });

  it('does not change the summary after discharge', async () => {
    vi.mocked(repo.findAdmissionById).mockResolvedValueOnce(admission({ status: 'DISCHARGED' }));
    await expect(
      ipdService.saveDischargeSummary(ctx, 'adm-1', {
        finalDiagnosis: 'x',
        treatmentGiven: 'y',
        conditionAtDischarge: 'z',
      }),
    ).rejects.toMatchObject({ code: 'ADMISSION_NOT_ACTIVE' });
  });
});

describe('death recorded elsewhere', () => {
  it('closes the open stay, finalises the bill and frees the bed', async () => {
    vi.mocked(repo.findOpenAdmissionForPatient).mockResolvedValueOnce(admission());
    vi.mocked(billingService.runningBill).mockResolvedValueOnce(
      bill({ status: 'DRAFT', billNumber: null }),
    );
    vi.mocked(billingService.finaliseRunningBill).mockResolvedValueOnce(
      bill({ paidMinor: 0, dueMinor: 500_000, depositAppliedMinor: 0 }),
    );
    vi.mocked(billingService.applyDeposit).mockResolvedValueOnce(0);
    const diedAt = new Date('2026-11-04T10:00:00Z');

    expect(await ipdService.closeOnDeath(ctx, 'pat-1', diedAt, tx as never)).toBe('adm-1');

    expect(repo.claimOpenAdmission).toHaveBeenCalledWith(
      ctx.user.branchId,
      'adm-1',
      3,
      expect.anything(),
      tx,
    );
    expect(billingService.finaliseRunningBill).toHaveBeenCalled();
    expect(bedsService.release).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ bedId: 'bed-1', admissionId: 'adm-1', patientId: 'pat-1' }),
      tx,
    );
    expect(repo.updateAdmission).toHaveBeenCalledWith(
      'adm-1',
      expect.objectContaining({
        status: 'DISCHARGED',
        dischargeReason: expect.stringContaining('unpaid'),
      }),
      tx,
    );
  });

  it('still closes the stay when billing refuses to finalise, noting why', async () => {
    vi.mocked(repo.findOpenAdmissionForPatient).mockResolvedValueOnce(
      admission({ dischargeSummary: null }),
    );
    vi.mocked(billingService.runningBill).mockResolvedValueOnce(bill({ status: 'CANCELLED' }));

    await ipdService.closeOnDeath(ctx, 'pat-1', new Date(), tx as never);

    expect(bedsService.release).toHaveBeenCalled();
    expect(repo.updateAdmission).toHaveBeenCalledWith(
      'adm-1',
      expect.objectContaining({
        status: 'DISCHARGED',
        dischargeReason: expect.stringContaining('not finalised'),
      }),
      tx,
    );
  });

  it('does nothing when the patient is not admitted', async () => {
    vi.mocked(repo.findOpenAdmissionForPatient).mockResolvedValueOnce(null);
    expect(await ipdService.closeOnDeath(ctx, 'pat-1', new Date(), tx as never)).toBeNull();
    expect(bedsService.release).not.toHaveBeenCalled();
  });
});

describe('admissionsSummary', () => {
  it('returns the admitted and discharged counts', async () => {
    vi.mocked(repo.countsByStatus).mockResolvedValueOnce([
      { status: 'ADMITTED', _count: { _all: 7 } },
      { status: 'DISCHARGED', _count: { _all: 240 } },
    ] as never);
    expect(await ipdService.admissionsSummary(ctx)).toEqual({ data: { admitted: 7, discharged: 240 } });
  });
});

describe('running stay totals', () => {
  it('counts room charges and takes the deposit off what is due', async () => {
    vi.mocked(repo.findByBill).mockResolvedValue({ id: 'adm-1', patientId: 'pat-1', dischargedAt: null } as any);
    vi.mocked(billingService.runningBill).mockResolvedValue(bill({ status: 'DRAFT', items: [{ category: 'LAB', totalMinor: 150_000 }, { category: 'ROOM', totalMinor: 1 }] }));
    vi.mocked(billingService.depositBalance).mockResolvedValue(100_000);
    const totals = await ipdService.runningStayTotals(ctx, ['bill-1']);
    expect(totals.get('bill-1')).toEqual({ totalMinor: 550_000, dueMinor: 450_000 });
  });

  it('refuses an emergency admission without its case', async () => {
    await expect(ipdService.admit(ctx, { ...admitInput, source: 'EMERGENCY' })).rejects.toMatchObject({ code: 'EMERGENCY_CASE_REQUIRED' });
    expect(repo.createAdmission).not.toHaveBeenCalled();
  });
});

