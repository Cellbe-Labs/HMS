import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeCtx } from '../../test/context.ts';
import { mockDbModule, tx } from '../../test/mock-db.ts';

vi.mock('../../database/client.ts', () => mockDbModule());
vi.mock('../../audit/index.ts', () => ({ auditService: { record: vi.fn() } }));
vi.mock('../settings/index.ts', () => ({
  settingsService: {
    nextId: vi.fn(async () => 'ER-000001'),
    getHospitalSummary: vi.fn(async () => ({ timezone: 'Asia/Kolkata' })),
  },
}));
vi.mock('../auth/index.ts', () => ({ usersService: { names: vi.fn(async () => new Map()) } }));
vi.mock('../patients/index.ts', () => ({
  patientsService: {
    brief: vi.fn(async (_ctx: unknown, id: string) => ({ id, mrn: 'MRN-1', fullName: 'Asha Rao' })),
    briefs: vi.fn(async () => new Map([['patient-1', { id: 'patient-1', mrn: 'MRN-1', fullName: 'Asha Rao' }]])),
    search: vi.fn(async () => ({ data: [], meta: { page: 1, pageSize: 50, total: 0 } })),
    registerEmergency: vi.fn(async () => ({ id: 'patient-1', mrn: 'MRN-1', fullName: 'Unknown ER-000001', version: 1 })),
    getProfile: vi.fn(async () => ({ id: 'patient-1', version: 4, phone: '' })),
    update: vi.fn(),
    markDeceased: vi.fn(),
    listVitals: vi.fn(async () => ({ data: [], meta: { page: 1, pageSize: 1, total: 0 } })),
  },
}));
vi.mock('../ipd/index.ts', () => ({
  ipdService: {
    admit: vi.fn(async () => ({ data: { id: 'adm-1', admissionNumber: 'IPD-000009' } })),
    listAdmissions: vi.fn(),
    listMedications: vi.fn(),
  },
}));
vi.mock('../beds/index.ts', () => ({ bedsService: { listWards: vi.fn(), bedsBriefs: vi.fn() } }));
// 'doctor-user' is a doctor's login; ctx.user (the test user) is not.
vi.mock('../staff/index.ts', () => ({ staffService: { isDoctorLogin: vi.fn(async (_ctx: unknown, userId: string) => userId === 'doctor-user' || userId === 'doctor-2') } }));
vi.mock('./emergency.repository.ts', () => ({
  emergencyRepository: {
    createCase: vi.fn(async (data: Record<string, unknown>) => ({ id: 'case-1', ...data })),
    findCaseById: vi.fn(),
    findOpenForPatient: vi.fn(async () => null),
    listCases: vi.fn(),
    openForCounts: vi.fn(),
    updateCase: vi.fn(async () => ({})),
    createNote: vi.fn(async (data: Record<string, unknown>) => ({ id: 'note-1', version: 1, createdAt: new Date(), isEnteredInError: false, errorReason: null, errorMarkedBy: null, errorMarkedAt: null, ...data })),
    findNote: vi.fn(),
    markNoteError: vi.fn(async (id: string, data: Record<string, unknown>) => ({ ...(note() as object), id, ...data, isEnteredInError: true })),
  },
}));

vi.mock('./mlc.repository.ts', () => ({ mlcRepository: { caseIdsWithMlc: vi.fn(async () => new Set<string>()) } }));

const { emergencyService } = await import('./emergency.service.ts');
const { closeCaseOnAdmission } = await import('./events/patient-admitted.ts');
const { emergencyRepository: repo } = await import('./emergency.repository.ts');
const { patientsService } = await import('../patients/index.ts');
const { ipdService } = await import('../ipd/index.ts');
const { auditService } = await import('../../audit/index.ts');
const { byTriageThenWait, canMove, triageOf, waitOf } = await import('./triage.ts');

const ctx = makeCtx(['emergency.read', 'emergency.register', 'emergency.triage', 'emergency.notes.write', 'emergency.disposition']);
const NOW = new Date('2026-11-11T06:00:00Z');

function emergencyCase(over: Record<string, unknown> = {}) {
  return {
    id: 'case-1',
    hospitalId: ctx.user.hospitalId,
    branchId: ctx.user.branchId,
    caseNumber: 'ER-000001',
    patientId: 'patient-1',
    arrivalTime: new Date(NOW.getTime() - 30 * 60_000),
    triageLevel: 3,
    triageNotes: null,
    triagedAt: NOW,
    triagedBy: ctx.user.id,
    chiefComplaint: 'Chest pain',
    assignedDoctorId: null,
    status: 'WAITING',
    detailsIncomplete: false,
    treatmentStartedAt: null,
    admissionId: null,
    disposition: null,
    dispositionNotes: null,
    outcome: null,
    diedAt: null,
    dischargedAt: null,
    version: 2,
    notes: [],
    ...over,
  } as never;
}

function note(over: Record<string, unknown> = {}) {
  return { id: 'note-1', caseId: 'case-1', version: 1, note: 'BP 90/60', authorId: ctx.user.id, authorName: 'Nurse', createdAt: NOW, isEnteredInError: false, errorReason: null, errorMarkedBy: null, errorMarkedAt: null, ...over } as never;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.mocked(repo.findCaseById).mockResolvedValue(emergencyCase());
});
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('quick registration', () => {
  it('refuses a second open case for a patient already in Emergency', async () => {
    vi.mocked(repo.findOpenForPatient).mockResolvedValueOnce(emergencyCase());
    await expect(
      emergencyService.createCase(ctx, { patientId: 'patient-1', newPatient: null, chiefComplaint: 'Fever', triageLevel: 3, triageNotes: null }),
    ).rejects.toMatchObject({ code: 'ALREADY_IN_EMERGENCY' });
    expect(repo.createCase).not.toHaveBeenCalled();
  });

  it('registers an unconscious patient with no name or phone, and records the details as incomplete', async () => {
    await emergencyService.createCase(ctx, {
      patientId: null,
      newPatient: { firstName: null, lastName: null, gender: 'UNKNOWN', ageYears: 40, phone: null },
      chiefComplaint: 'Found unconscious',
      triageLevel: 1,
      triageNotes: null,
    });
    expect(patientsService.registerEmergency).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ firstName: null, phone: null, gender: 'UNKNOWN', ageYears: 40, placeholderName: 'Unknown ER-000001' }),
      tx,
    );
    expect(repo.createCase).toHaveBeenCalledWith(
      expect.objectContaining({ patientId: 'patient-1', caseNumber: 'ER-000001', triageLevel: 1, detailsIncomplete: true, status: 'WAITING' }),
      tx,
    );
    expect(auditService.record).toHaveBeenCalledWith(ctx, expect.objectContaining({ entity: 'emergency_case', patientId: 'patient-1' }), tx);
  });

  it('refuses a new case for a patient recorded as deceased', async () => {
    vi.mocked(patientsService.brief).mockResolvedValueOnce({ id: 'patient-1', mrn: 'MRN-1', fullName: 'Asha Rao', deceasedAt: new Date('2026-11-01') } as never);
    await expect(emergencyService.createCase(ctx, { patientId: 'patient-1', newPatient: null, chiefComplaint: 'Fall', triageLevel: 4, triageNotes: null })).rejects.toMatchObject({ code: 'PATIENT_DECEASED' });
    expect(repo.createCase).not.toHaveBeenCalled();
  });

  it('uses a registered patient as is, with complete details', async () => {
    await emergencyService.createCase(ctx, { patientId: 'patient-1', newPatient: null, chiefComplaint: 'Fall', triageLevel: 4, triageNotes: null });
    expect(patientsService.registerEmergency).not.toHaveBeenCalled();
    expect(repo.createCase).toHaveBeenCalledWith(expect.objectContaining({ detailsIncomplete: false }), tx);
  });

  it('lets the desk complete the details later, against the case version', async () => {
    vi.mocked(repo.findCaseById).mockResolvedValue(emergencyCase({ detailsIncomplete: true }));
    await emergencyService.completeDetails(ctx, 'case-1', { firstName: 'Ravi', lastName: 'Kumar', gender: 'MALE', ageYears: 42, phone: '9876543210', version: 2 });
    expect(patientsService.update).toHaveBeenCalledWith(ctx, 'patient-1', expect.objectContaining({ firstName: 'Ravi', phone: '9876543210', ageYears: 42, version: 4 }));
    expect(repo.updateCase).toHaveBeenCalledWith('case-1', expect.objectContaining({ detailsIncomplete: false }), 2, tx);
  });

  it('refuses to complete details from a stale copy', async () => {
    await expect(
      emergencyService.completeDetails(ctx, 'case-1', { firstName: 'Ravi', lastName: null, gender: 'MALE', phone: null, version: 1 }),
    ).rejects.toMatchObject({ code: 'STALE_RECORD' });
    expect(patientsService.update).not.toHaveBeenCalled();
  });
});

describe('triage and the board', () => {
  it('has the Manchester levels and target times', () => {
    expect([1, 2, 3, 4, 5].map((l) => [triageOf(l).name, triageOf(l).targetMinutes])).toEqual([
      ['Immediate', 0],
      ['Very urgent', 10],
      ['Urgent', 60],
      ['Standard', 120],
      ['Non-urgent', 240],
    ]);
  });

  it('sorts by level, then the longest wait', () => {
    const at = (min: number) => new Date(NOW.getTime() - min * 60_000);
    const cases = [
      { id: 'a', triageLevel: 3, arrivalTime: at(5), status: 'WAITING', treatmentStartedAt: null },
      { id: 'b', triageLevel: 1, arrivalTime: at(1), status: 'WAITING', treatmentStartedAt: null },
      { id: 'c', triageLevel: 3, arrivalTime: at(50), status: 'WAITING', treatmentStartedAt: null },
    ];
    expect(cases.sort(byTriageThenWait).map((c) => c.id)).toEqual(['b', 'c', 'a']);
  });

  it('flags a waiting patient past the target in words, and not one in treatment', () => {
    const arrival = new Date(NOW.getTime() - 25 * 60_000);
    expect(waitOf({ triageLevel: 2, arrivalTime: arrival, status: 'WAITING', treatmentStartedAt: null }, NOW)).toMatchObject({
      waitMinutes: 25,
      overdue: true,
      overdueText: 'Past target by 15 min',
    });
    expect(waitOf({ triageLevel: 3, arrivalTime: arrival, status: 'WAITING', treatmentStartedAt: null }, NOW).overdue).toBe(false);
    expect(waitOf({ triageLevel: 2, arrivalTime: arrival, status: 'IN_TREATMENT', treatmentStartedAt: NOW }, NOW).overdue).toBe(false);
  });

  it('lists open cases with the wait and the flag', async () => {
    vi.mocked(repo.listCases).mockResolvedValueOnce({ total: 1, data: [emergencyCase({ triageLevel: 2 })] });
    const page = await emergencyService.listCases(ctx, { status: 'OPEN', page: 1, pageSize: 25, search: undefined, sort: undefined });
    expect(page.data[0]).toMatchObject({ caseNumber: 'ER-000001', triageName: 'Very urgent', waitMinutes: 30, overdue: true, overdueText: 'Past target by 20 min' });
    expect(page.meta.total).toBe(1);
  });

  it('changes the triage level against the version and audits the change', async () => {
    await emergencyService.updateTriage(ctx, 'case-1', { triageLevel: 1, triageNotes: 'Unresponsive', version: 2 });
    expect(repo.updateCase).toHaveBeenCalledWith('case-1', expect.objectContaining({ triageLevel: 1, triagedBy: ctx.user.id }), 2, tx);
    expect(auditService.record).toHaveBeenCalledWith(ctx, expect.objectContaining({ changes: { triageLevel: { from: 3, to: 1 } } }), tx);
  });

  it('refuses a stale triage change and one on a closed case', async () => {
    await expect(emergencyService.updateTriage(ctx, 'case-1', { triageLevel: 1, triageNotes: null, version: 1 })).rejects.toMatchObject({ code: 'STALE_RECORD' });
    vi.mocked(repo.findCaseById).mockResolvedValueOnce(emergencyCase({ status: 'DISCHARGED' }));
    await expect(emergencyService.updateTriage(ctx, 'case-1', { triageLevel: 1, triageNotes: null, version: 2 })).rejects.toMatchObject({ code: 'CASE_CLOSED' });
    expect(repo.updateCase).not.toHaveBeenCalled();
  });

  it('audits every read of a case with the patient', async () => {
    await emergencyService.getCase(ctx, 'case-1');
    expect(auditService.record).toHaveBeenCalledWith(ctx, expect.objectContaining({ action: 'read', patientId: 'patient-1' }));
  });
});

describe('case notes', () => {
  it('only adds notes; there is no way to edit or delete one', async () => {
    const res = await emergencyService.addNote(ctx, 'case-1', { note: 'BP 90/60' });
    expect(res.data.note).toBe('BP 90/60');
    expect(Object.keys(emergencyService)).not.toContain('updateNote');
    expect(Object.keys(emergencyService)).not.toContain('deleteNote');
  });

  it('marks a wrong note entered in error with a reason, keeping its text', async () => {
    vi.mocked(repo.findNote).mockResolvedValueOnce(note());
    const res = await emergencyService.markNoteError(ctx, 'case-1', 'note-1', { reason: 'Wrong patient', version: 1 });
    expect(repo.markNoteError).toHaveBeenCalledWith('note-1', expect.objectContaining({ errorReason: 'Wrong patient', errorMarkedBy: ctx.user.id }), 1, tx);
    expect(res.data).toMatchObject({ note: 'BP 90/60', isEnteredInError: true, errorReason: 'Wrong patient' });
  });

  it('refuses to mark a note twice', async () => {
    vi.mocked(repo.findNote).mockResolvedValueOnce(note({ isEnteredInError: true }));
    await expect(emergencyService.markNoteError(ctx, 'case-1', 'note-1', { reason: 'Again', version: 1 })).rejects.toMatchObject({ code: 'ALREADY_IN_ERROR' });
  });
});

describe('status', () => {
  it('allows only the forward transitions', () => {
    expect(canMove('WAITING', 'IN_TREATMENT')).toBe(true);
    expect(canMove('IN_TREATMENT', 'DISCHARGED')).toBe(true);
    expect(canMove('IN_TREATMENT', 'WAITING')).toBe(false);
    expect(canMove('DISCHARGED', 'IN_TREATMENT')).toBe(false);
    expect(canMove('ADMITTED', 'DISCHARGED')).toBe(false);
  });

  it('starts treatment with the doctor chosen', async () => {
    await emergencyService.updateStatus(ctx, 'case-1', { status: 'IN_TREATMENT', doctorId: 'doctor-2', disposition: null, dispositionNotes: null, outcome: null, diedAt: null, version: 2 });
    expect(repo.updateCase).toHaveBeenCalledWith('case-1', expect.objectContaining({ status: 'IN_TREATMENT', treatmentStartedAt: NOW, assignedDoctorId: 'doctor-2' }), 2, tx);
  });

  it('records the user as the doctor only when they are one', async () => {
    // The test user is not a doctor: treatment starts with no doctor named.
    await emergencyService.updateStatus(ctx, 'case-1', { status: 'IN_TREATMENT', disposition: null, dispositionNotes: null, outcome: null, diedAt: null, version: 2 });
    expect(repo.updateCase).toHaveBeenCalledWith('case-1', expect.objectContaining({ status: 'IN_TREATMENT', assignedDoctorId: null }), 2, tx);

    const doctor = { ...ctx, user: { ...ctx.user, id: 'doctor-user' } };
    await emergencyService.updateStatus(doctor, 'case-1', { status: 'IN_TREATMENT', disposition: null, dispositionNotes: null, outcome: null, diedAt: null, version: 2 });
    expect(repo.updateCase).toHaveBeenLastCalledWith('case-1', expect.objectContaining({ assignedDoctorId: 'doctor-user' }), 2, tx);
  });

  it('refuses someone who is not a doctor as the treating doctor', async () => {
    await expect(
      emergencyService.updateStatus(ctx, 'case-1', { status: 'IN_TREATMENT', doctorId: 'nurse-user', disposition: null, dispositionNotes: null, outcome: null, diedAt: null, version: 2 }),
    ).rejects.toMatchObject({ code: 'NOT_A_DOCTOR' });
  });

  it('discharges with the disposition and closing time', async () => {
    vi.mocked(repo.findCaseById).mockResolvedValue(emergencyCase({ status: 'IN_TREATMENT' }));
    await emergencyService.updateStatus(ctx, 'case-1', { status: 'DISCHARGED', disposition: 'Home with advice', dispositionNotes: null, outcome: null, diedAt: null, version: 2 });
    expect(repo.updateCase).toHaveBeenCalledWith('case-1', expect.objectContaining({ status: 'DISCHARGED', disposition: 'Home with advice', dischargedAt: NOW }), 2, tx);
  });

  it('records LAMA as the outcome without touching the patient record', async () => {
    vi.mocked(repo.findCaseById).mockResolvedValue(emergencyCase({ status: 'IN_TREATMENT' }));
    await emergencyService.updateStatus(ctx, 'case-1', { status: 'DISCHARGED', outcome: 'LAMA', diedAt: null, disposition: 'Left against advice, form signed', dispositionNotes: null, version: 2 });
    expect(repo.updateCase).toHaveBeenCalledWith('case-1', expect.objectContaining({ status: 'DISCHARGED', outcome: 'LAMA', diedAt: null }), 2, tx);
    expect(patientsService.markDeceased).not.toHaveBeenCalled();
  });

  it('records a death in Emergency on the patient, in the same transaction', async () => {
    vi.mocked(repo.findCaseById).mockResolvedValue(emergencyCase({ status: 'IN_TREATMENT' }));
    const at = new Date(NOW.getTime() - 5 * 60_000);
    await emergencyService.updateStatus(ctx, 'case-1', { status: 'DISCHARGED', outcome: 'DIED', diedAt: at, disposition: 'Declared dead', dispositionNotes: null, version: 2 });
    expect(repo.updateCase).toHaveBeenCalledWith('case-1', expect.objectContaining({ outcome: 'DIED', diedAt: at }), 2, tx);
    expect(patientsService.markDeceased).toHaveBeenCalledWith(ctx, 'patient-1', at, tx);
  });

  it('refuses a time of death before arrival', async () => {
    vi.mocked(repo.findCaseById).mockResolvedValue(emergencyCase({ status: 'IN_TREATMENT' }));
    await expect(
      emergencyService.updateStatus(ctx, 'case-1', { status: 'DISCHARGED', outcome: 'DIED', diedAt: new Date(NOW.getTime() - 3 * 3600_000), disposition: 'Declared dead', dispositionNotes: null, version: 2 }),
    ).rejects.toMatchObject({ code: 'INVALID_TIME' });
    expect(patientsService.markDeceased).not.toHaveBeenCalled();
  });

  it('accepts an outcome only with its status', async () => {
    const { updateEmergencyStatusSchema } = await import('./emergency.schemas.ts');
    expect(updateEmergencyStatusSchema.safeParse({ status: 'TRANSFERRED', outcome: 'REFERRED', disposition: 'City Hospital', version: 1 }).success).toBe(true);
    expect(updateEmergencyStatusSchema.safeParse({ status: 'TRANSFERRED', outcome: 'DIED', disposition: 'x', version: 1 }).success).toBe(false);
    expect(updateEmergencyStatusSchema.safeParse({ status: 'IN_TREATMENT', outcome: 'LAMA', version: 1 }).success).toBe(false);
  });

  it('refuses to reopen a closed case', async () => {
    vi.mocked(repo.findCaseById).mockResolvedValue(emergencyCase({ status: 'TRANSFERRED' }));
    await expect(
      emergencyService.updateStatus(ctx, 'case-1', { status: 'IN_TREATMENT', disposition: null, dispositionNotes: null, outcome: null, diedAt: null, version: 2 }),
    ).rejects.toMatchObject({ code: 'INVALID_STATUS_CHANGE' });
  });
});

describe('death recorded elsewhere', () => {
  it('closes the patient\'s open case as died when the mortuary admits the body', async () => {
    vi.mocked(repo.findOpenForPatient).mockResolvedValueOnce(emergencyCase({ status: 'IN_TREATMENT' }));
    const at = new Date(NOW.getTime() - 60_000);
    expect(await emergencyService.closeOnDeath(ctx, 'patient-1', at, tx as never)).toBe('case-1');
    expect(repo.updateCase).toHaveBeenCalledWith('case-1', expect.objectContaining({ status: 'DISCHARGED', outcome: 'DIED', diedAt: at }), 2, tx);
  });

  it('does nothing when the patient has no open case', async () => {
    expect(await emergencyService.closeOnDeath(ctx, 'patient-1', NOW, tx as never)).toBeNull();
    expect(repo.updateCase).not.toHaveBeenCalled();
  });
});

describe('admit', () => {
  const input = { admittingDoctorId: 'doc-1', bedId: 'bed-1', departmentId: null, reason: 'Observation', version: 2 };

  it('admits through IPD from the case', async () => {
    await emergencyService.admit(ctx, 'case-1', input);
    expect(ipdService.admit).toHaveBeenCalledWith(ctx, expect.objectContaining({ patientId: 'patient-1', bedId: 'bed-1', source: 'EMERGENCY', sourceVisitId: 'case-1' }));
  });

  const admitted = { name: 'IpdPatientAdmitted' as const, admissionId: 'adm-1', admissionNumber: 'IPD-000009', emergencyCaseId: 'case-1', patientId: 'patient-1', wardId: 'w', bedId: 'bed-1', branchId: 'b', hospitalId: 'h' };

  it('closes the case when its admission is made, from any screen', async () => {
    await closeCaseOnAdmission(ctx, admitted, tx as never);
    expect(repo.updateCase).toHaveBeenCalledWith('case-1', expect.objectContaining({ status: 'ADMITTED', admissionId: 'adm-1', disposition: 'Admitted as IPD-000009' }), 2, tx);
  });

  it('refuses a case of another patient or one already closed, so the admission is rolled back', async () => {
    await expect(closeCaseOnAdmission(ctx, { ...admitted, patientId: 'someone-else' }, tx as never)).rejects.toMatchObject({ code: 'EMERGENCY_CASE_NOT_OPEN' });
    vi.mocked(repo.findCaseById).mockResolvedValueOnce(emergencyCase({ status: 'DISCHARGED' }));
    await expect(closeCaseOnAdmission(ctx, admitted, tx as never)).rejects.toMatchObject({ code: 'EMERGENCY_CASE_NOT_OPEN' });
    expect(repo.updateCase).not.toHaveBeenCalled();
  });

  it('does not admit a closed case or from a stale copy', async () => {
    vi.mocked(repo.findCaseById).mockResolvedValueOnce(emergencyCase({ status: 'DISCHARGED' }));
    await expect(emergencyService.admit(ctx, 'case-1', input)).rejects.toMatchObject({ code: 'INVALID_STATUS_CHANGE' });
    await expect(emergencyService.admit(ctx, 'case-1', { ...input, version: 1 })).rejects.toMatchObject({ code: 'STALE_RECORD' });
    expect(ipdService.admit).not.toHaveBeenCalled();
  });
});

describe('summary', () => {
  it('counts open cases and those waiting past their target', async () => {
    const ago = (min: number) => new Date(Date.now() - min * 60_000);
    vi.mocked(repo.openForCounts).mockResolvedValueOnce([
      { triageLevel: 2, arrivalTime: ago(30), status: 'WAITING', treatmentStartedAt: null },
      { triageLevel: 4, arrivalTime: ago(30), status: 'WAITING', treatmentStartedAt: null },
      { triageLevel: 1, arrivalTime: ago(90), status: 'IN_TREATMENT', treatmentStartedAt: ago(80) },
    ] as never);
    expect(await emergencyService.summary(ctx)).toEqual({ data: { open: 3, waiting: 2, inTreatment: 1, overdue: 1 } });
  });
});
