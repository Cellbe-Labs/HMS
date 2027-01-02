import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeCtx } from '../../test/context.ts';
import { mockDbModule } from '../../test/mock-db.ts';

vi.mock('../../database/client.ts', () => mockDbModule());
vi.mock('../../audit/index.ts', () => ({ auditService: { record: vi.fn() }, diffChanges: vi.fn(() => null) }));
vi.mock('../settings/index.ts', () => ({ settingsService: { getHospitalSummary: vi.fn(async () => ({ name: 'City Hospital', timezone: 'Asia/Kolkata' })) } }));
vi.mock('../auth/index.ts', () => ({ usersService: { names: vi.fn(async () => new Map()) } }));
vi.mock('../notifications/index.ts', () => ({ outboundService: { queue: vi.fn(async () => ({ id: 'msg-1' })) } }));
vi.mock('../patients/index.ts', () => ({
  patientsService: {
    brief: vi.fn(async (_ctx: unknown, id: string) => ({ id, mrn: 'MRN-2026-000001', fullName: 'Asha Rao', firstName: 'Asha', phone: '+919876543210', deceasedAt: null })),
    briefs: vi.fn(async () => new Map([['patient-1', { id: 'patient-1', mrn: 'MRN-2026-000001', fullName: 'Asha Rao', firstName: 'Asha', lastName: 'Rao' }]])),
  },
}));
vi.mock('../hr/index.ts', () => ({ hrService: { presenceOn: vi.fn(async () => new Map()) } }));
vi.mock('../billing/index.ts', () => ({ billingService: { createAppointmentFeeBill: vi.fn(async () => ({ billId: 'bill-1', created: true })), appointmentFeeBills: vi.fn(async () => new Map()) } }));
vi.mock('../staff/index.ts', () => ({ staffService: { consultationFee: vi.fn(async () => 80000), doctorsOn: vi.fn(), staffIdForUser: vi.fn(async () => null), names: vi.fn(async () => new Map([['doc-1', 'Dr Meera Iyer']])) } }));
vi.mock('./appointments.repository.ts', () => ({
  appointmentsRepository: {
    lockDoctorDay: vi.fn(),
    takenStarts: vi.fn(async () => new Set<number>()),
    findOpenFor: vi.fn(async () => null),
    nextToken: vi.fn(async () => 7),
    create: vi.fn(async (data: Record<string, unknown>) => ({ id: 'appt-1', version: 1, createdAt: new Date(), ...data })),
    find: vi.fn(),
    update: vi.fn(async (id: string, data: Record<string, unknown>) => ({ ...appointment(), id, ...data })),
    countsByDoctor: vi.fn(async () => []),
    firstWithStatus: vi.fn(async () => null),
    queueFor: vi.fn(async () => []),
    findOpenForGuest: vi.fn(async () => null),
    waitingLine: vi.fn(async () => []),
    setRanks: vi.fn(),
    findSession: vi.fn(async () => null),
    sessionsOn: vi.fn(async () => []),
    createSession: vi.fn(async (data: Record<string, unknown>) => ({ id: 'sess-1', version: 1, ...data })),
    updateSession: vi.fn(async (id: string, data: Record<string, unknown>) => ({ id, version: 3, ...data })),
    openFor: vi.fn(async () => []),
    walkInCount: vi.fn(async () => 0),
    countsByStatus: vi.fn(async () => []),
  },
}));

const { appointmentsService, displayName, slotTimes, TRANSITIONS } = await import('./appointments.service.ts');
const { outboundService } = await import('../notifications/index.ts');
const { appointmentsRepository: repo } = await import('./appointments.repository.ts');
const { staffService } = await import('../staff/index.ts');
const { billingService } = await import('../billing/index.ts');
const { hrService } = await import('../hr/index.ts');
const { auditService } = await import('../../audit/index.ts');
const { patientsService } = await import('../patients/index.ts');
const { env } = await import('../../config/env.ts');

const desk = makeCtx(['appointments.read', 'appointments.book']);
const doctorCtx = makeCtx(['appointments.read', 'appointments.consult']);

// 30 Oct 2026 08:00 in India (02:30 UTC): the morning session has not started.
const NOW = new Date('2026-10-30T02:30:00Z');
const TODAY = '2026-10-30';

const morning = { startMinute: 9 * 60, endMinute: 10 * 60, slotMinutes: 15, room: 'OPD 2' };
function doctor(overrides: Record<string, unknown> = {}) {
  return { id: 'doc-1', fullName: 'Dr Meera Iyer', specialty: 'General medicine', department: null, onLeave: false, sessions: [morning], ...overrides };
}

function appointment(overrides: Record<string, unknown> = {}) {
  return {
    id: 'appt-1',
    hospitalId: 'h',
    branchId: 'b',
    patientId: 'patient-1',
    guestName: null,
    guestPhone: null,
    queueRank: null,
    doctorId: 'doc-1',
    date: new Date(`${TODAY}T00:00:00Z`),
    startAt: new Date('2026-10-30T03:30:00Z'),
    slotMinutes: 15,
    room: 'OPD 2',
    kind: 'SCHEDULED',
    visitType: 'NEW',
    tokenNumber: 3,
    status: 'BOOKED',
    channel: 'FRONT_DESK',
    mode: 'IN_PERSON',
    videoLink: null,
    remindedAt: null,
    reason: null,
    note: null,
    cancelReason: null,
    checkedInAt: null,
    startedAt: null,
    completedAt: null,
    cancelledAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    version: 2,
    createdBy: null,
    updatedBy: null,
    ...overrides,
  };
}

function session(overrides: Record<string, unknown> = {}) {
  return {
    id: 'sess-1',
    hospitalId: 'h',
    branchId: 'b',
    doctorId: 'doc-1',
    date: new Date(`${TODAY}T00:00:00Z`),
    status: 'NOT_STARTED',
    startedAt: null,
    pausedAt: null,
    endedAt: null,
    delayMinutes: null,
    delayReason: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    version: 2,
    createdBy: null,
    updatedBy: null,
    ...overrides,
  };
}

const booking = (overrides: Record<string, unknown> = {}) =>
  ({ patientId: 'patient-1', doctorId: 'doc-1', date: TODAY, time: '09:30', kind: 'SCHEDULED', visitType: 'NEW', channel: 'FRONT_DESK', mode: 'IN_PERSON', videoLink: null, notifyPatient: true, reason: 'Fever for 3 days', note: null, ...overrides }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.mocked(staffService.doctorsOn).mockResolvedValue([doctor()] as never);
});
afterEach(() => vi.useRealTimers());

describe('slotTimes', () => {
  it('cuts each session into whole slots', () => {
    expect(slotTimes([morning]).map((s) => s.time)).toEqual(['09:00', '09:15', '09:30', '09:45']);
    // A 50-minute session at 20 minutes has two whole slots; the last 10 minutes are not a slot.
    expect(slotTimes([{ startMinute: 14 * 60, endMinute: 14 * 60 + 50, slotMinutes: 20, room: null }]).map((s) => s.time)).toEqual(['14:00', '14:20']);
  });

  it('puts several sessions in time order', () => {
    const evening = { startMinute: 17 * 60, endMinute: 17 * 60 + 30, slotMinutes: 30, room: null };
    expect(slotTimes([evening, morning]).map((s) => s.time)).toEqual(['09:00', '09:15', '09:30', '09:45', '17:00']);
  });
});

describe('slots', () => {
  it('marks taken and past slots unavailable', async () => {
    vi.setSystemTime(new Date('2026-10-30T03:35:00Z')); // 09:05 in India
    vi.mocked(repo.takenStarts).mockResolvedValueOnce(new Set([new Date('2026-10-30T04:00:00Z').getTime()])); // 09:30
    const day = await appointmentsService.slots(desk, 'doc-1', TODAY);
    expect(day.slots.map((s) => [s.time, s.available, s.taken])).toEqual([
      ['09:00', false, false],
      ['09:15', true, false],
      ['09:30', false, true],
      ['09:45', true, false],
    ]);
  });
});

describe('booking', () => {
  it('books a free slot with the next token, under a lock on the doctor\'s day', async () => {
    const result = await appointmentsService.book(desk, booking());
    expect(repo.lockDoctorDay).toHaveBeenCalledWith('doc-1', TODAY, expect.anything());
    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'BOOKED', tokenNumber: 7, startAt: new Date('2026-10-30T04:00:00Z'), slotMinutes: 15, room: 'OPD 2' }),
      expect.anything(),
    );
    expect(result).toMatchObject({ time: '09:30', tokenNumber: 7, doctor: { name: 'Dr Meera Iyer' } });
    expect(auditService.record).toHaveBeenCalledWith(desk, expect.objectContaining({ action: 'create', patientId: 'patient-1' }), expect.anything());
  });

  it('refuses a taken slot, a time that is not a slot, a past time and a doctor on leave', async () => {
    vi.mocked(repo.takenStarts).mockResolvedValueOnce(new Set([new Date('2026-10-30T04:00:00Z').getTime()]));
    await expect(appointmentsService.book(desk, booking())).rejects.toMatchObject({ code: 'SLOT_TAKEN' });
    await expect(appointmentsService.book(desk, booking({ time: '09:10' }))).rejects.toMatchObject({ code: 'NOT_A_SLOT' });
    vi.setSystemTime(new Date('2026-10-30T04:05:00Z')); // 09:35
    await expect(appointmentsService.book(desk, booking({ time: '09:30' }))).rejects.toMatchObject({ code: 'SLOT_IN_PAST' });
    vi.mocked(staffService.doctorsOn).mockResolvedValue([doctor({ onLeave: true })] as never);
    await expect(appointmentsService.book(desk, booking({ time: '09:45' }))).rejects.toMatchObject({ code: 'DOCTOR_ON_LEAVE' });
    expect(repo.create).not.toHaveBeenCalled();
  });

  it('allows one open appointment per patient, doctor and day', async () => {
    vi.mocked(repo.findOpenFor).mockResolvedValueOnce(appointment({ tokenNumber: 2 }) as never);
    await expect(appointmentsService.book(desk, booking())).rejects.toMatchObject({ code: 'ALREADY_BOOKED' });
  });

  it('adds a walk-in to today\'s queue, already checked in, with no slot', async () => {
    await appointmentsService.book(desk, booking({ kind: 'WALK_IN', time: null }));
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ kind: 'WALK_IN', status: 'CHECKED_IN', startAt: null, slotMinutes: null, tokenNumber: 7, checkedInAt: NOW }), expect.anything());
    await expect(appointmentsService.book(desk, booking({ kind: 'WALK_IN', time: null, date: '2026-10-31' }))).rejects.toMatchObject({ code: 'WALK_IN_TODAY_ONLY' });
  });
});

describe('walk-in after OPD hours', () => {
  it('refuses a walk-in once the last session has ended, in hospital time', async () => {
    vi.setSystemTime(new Date('2026-10-30T12:30:00Z')); // 18:00 in India; the session ended at 10:00
    await expect(appointmentsService.book(desk, booking({ kind: 'WALK_IN', time: null }))).rejects.toMatchObject({ code: 'OPD_OVER' });
    expect(repo.create).not.toHaveBeenCalled();
  });

  it('lets a supervisor add one after hours with a reason, and refuses the reason from the desk', async () => {
    vi.setSystemTime(new Date('2026-10-30T12:30:00Z'));
    const supervisor = makeCtx(['appointments.read', 'appointments.book', 'appointments.session.manage']);
    await appointmentsService.book(supervisor, booking({ kind: 'WALK_IN', time: null, afterHoursReason: 'Doctor agreed to see an emergency referral' }));
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ kind: 'WALK_IN' }), expect.anything());
    await expect(appointmentsService.book(desk, booking({ kind: 'WALK_IN', time: null, afterHoursReason: 'please' }))).rejects.toMatchObject({ status: 403 });
  });
});

describe('doctor presence today', () => {
  const present = (entries: [string, 'PRESENT' | 'LEFT'][]) => vi.mocked(hrService.presenceOn).mockResolvedValueOnce(new Map(entries));

  it('shows PRESENT for a doctor checked in and not out', async () => {
    present([['doc-1', 'PRESENT']]);
    const [day] = await appointmentsService.doctors(desk, TODAY);
    expect(day!.presence).toBe('PRESENT');
    expect(hrService.presenceOn).toHaveBeenCalledWith(desk, ['doc-1'], TODAY);
  });

  it('shows LEFT for a doctor who has checked out', async () => {
    present([['doc-1', 'LEFT']]);
    expect((await appointmentsService.doctors(desk, TODAY))[0]!.presence).toBe('LEFT');
  });

  it('shows NOT_IN_YET for a scheduled doctor with no check-in', async () => {
    expect((await appointmentsService.doctors(desk, TODAY))[0]!.presence).toBe('NOT_IN_YET');
  });

  it('shows ON_LEAVE for a doctor on leave, whatever HR says', async () => {
    vi.mocked(staffService.doctorsOn).mockResolvedValue([doctor({ onLeave: true })] as never);
    present([['doc-1', 'PRESENT']]);
    expect((await appointmentsService.doctors(desk, TODAY))[0]!.presence).toBe('ON_LEAVE');
  });

  it('is null on other dates, without asking HR', async () => {
    expect((await appointmentsService.doctors(desk, '2026-10-31'))[0]!.presence).toBeNull();
    expect(hrService.presenceOn).not.toHaveBeenCalled();
  });

  it('books a walk-in and a slot today for a doctor not in yet, with a warning', async () => {
    const walkIn = await appointmentsService.book(desk, booking({ kind: 'WALK_IN', time: null }));
    expect(walkIn.warning).toMatch(/Dr Meera Iyer has not checked in yet today/);
    const scheduled = await appointmentsService.book(desk, booking());
    expect(scheduled.warning).toMatch(/not checked in yet/);
    expect(repo.create).toHaveBeenCalledTimes(2);
  });

  it('gives no warning when the doctor is in, or for another day', async () => {
    present([['doc-1', 'PRESENT']]);
    expect((await appointmentsService.book(desk, booking())).warning).toBeNull();
    expect((await appointmentsService.book(desk, booking({ date: '2026-10-31' }))).warning).toBeNull();
  });
});

describe('collecting the fee', () => {
  it('bills the fee that was quoted (the doctor\'s fee for the visit type) once', async () => {
    vi.mocked(repo.find).mockResolvedValueOnce(appointment() as never);
    expect(await appointmentsService.collectFee(desk, 'appt-1')).toEqual({ billId: 'bill-1', feeMinor: 80000, created: true });
    expect(staffService.consultationFee).toHaveBeenCalledWith(desk, 'doc-1', 'NEW', expect.anything());
    expect(billingService.createAppointmentFeeBill).toHaveBeenCalledWith(
      desk,
      { patientId: 'patient-1', appointmentId: 'appt-1', feeName: 'Consultation: Dr Meera Iyer', feeMinor: 80000 },
      expect.anything(),
    );
  });

  it('refuses a booking without a patient or fee, and a cancelled one', async () => {
    vi.mocked(repo.find).mockResolvedValueOnce(appointment({ patientId: null }) as never);
    await expect(appointmentsService.collectFee(desk, 'appt-1')).rejects.toMatchObject({ code: 'PATIENT_FIRST' });
    vi.mocked(repo.find).mockResolvedValueOnce(appointment({ status: 'CANCELLED' }) as never);
    await expect(appointmentsService.collectFee(desk, 'appt-1')).rejects.toMatchObject({ code: 'INVALID_STATUS_CHANGE' });
    vi.mocked(repo.find).mockResolvedValueOnce(appointment() as never);
    vi.mocked(staffService.consultationFee).mockResolvedValueOnce(null);
    await expect(appointmentsService.collectFee(desk, 'appt-1')).rejects.toMatchObject({ code: 'NO_FEE_SET' });
    expect(billingService.createAppointmentFeeBill).not.toHaveBeenCalled();
  });
});

describe('the queue', () => {
  it('undoes a check-in: back to booked, out of the line, audited', async () => {
    vi.mocked(repo.find).mockResolvedValueOnce(appointment({ status: 'CHECKED_IN' }) as never);
    await appointmentsService.changeStatus(desk, 'appt-1', { status: 'BOOKED', reason: null, version: 2 });
    expect(repo.update).toHaveBeenCalledWith('appt-1', expect.objectContaining({ status: 'BOOKED', checkedInAt: null, queueRank: null }), expect.anything(), 2);
    expect(auditService.record).toHaveBeenCalled();
  });

  it('only allows the next steps, each by the right person', () => {
    expect(Object.keys(TRANSITIONS.BOOKED)).toEqual(['CHECKED_IN', 'NO_SHOW', 'CANCELLED']);
    expect(TRANSITIONS.CHECKED_IN.IN_CONSULTATION).toBe('appointments.consult');
    expect(TRANSITIONS.CHECKED_IN.BOOKED).toBe('appointments.book');
    expect(TRANSITIONS.COMPLETED).toEqual({});
  });

  it('checks a patient in, then the doctor calls them in and completes', async () => {
    vi.mocked(repo.find).mockResolvedValueOnce(appointment() as never);
    await appointmentsService.changeStatus(desk, 'appt-1', { status: 'CHECKED_IN', reason: null, version: 2 });
    expect(repo.update).toHaveBeenCalledWith('appt-1', expect.objectContaining({ status: 'CHECKED_IN', checkedInAt: NOW }), expect.anything(), 2);

    vi.mocked(repo.find).mockResolvedValueOnce(appointment({ status: 'CHECKED_IN' }) as never);
    await expect(appointmentsService.changeStatus(desk, 'appt-1', { status: 'IN_CONSULTATION', reason: null, version: 2 })).rejects.toMatchObject({ status: 403 });

    vi.mocked(repo.find).mockResolvedValueOnce(appointment({ status: 'CHECKED_IN' }) as never);
    await appointmentsService.changeStatus(doctorCtx, 'appt-1', { status: 'IN_CONSULTATION', reason: null, version: 2 });
    expect(repo.update).toHaveBeenLastCalledWith('appt-1', expect.objectContaining({ status: 'IN_CONSULTATION', startedAt: NOW }), expect.anything(), 2);
  });

  it('refuses steps out of order and stale changes', async () => {
    vi.mocked(repo.find).mockResolvedValueOnce(appointment({ status: 'COMPLETED' }) as never);
    await expect(appointmentsService.changeStatus(desk, 'appt-1', { status: 'CANCELLED', reason: 'x', version: 2 })).rejects.toMatchObject({ code: 'INVALID_STATUS_CHANGE' });
    vi.mocked(repo.find).mockResolvedValueOnce(appointment() as never);
    await expect(appointmentsService.changeStatus(desk, 'appt-1', { status: 'CHECKED_IN', reason: null, version: 1 })).rejects.toMatchObject({ code: 'STALE_RECORD' });
  });

  it('marks a no-show only after the appointment time plus the grace period and any delay', async () => {
    vi.mocked(repo.find).mockResolvedValueOnce(appointment() as never);
    await expect(appointmentsService.changeStatus(desk, 'appt-1', { status: 'NO_SHOW', reason: null, version: 2 })).rejects.toMatchObject({ code: 'TOO_EARLY_FOR_NO_SHOW' });
    // Slot 09:00 (03:30 UTC); 09:10 is inside the 15-minute grace.
    vi.setSystemTime(new Date('2026-10-30T03:40:00Z'));
    vi.mocked(repo.find).mockResolvedValueOnce(appointment() as never);
    await expect(appointmentsService.changeStatus(desk, 'appt-1', { status: 'NO_SHOW', reason: null, version: 2 })).rejects.toMatchObject({ code: 'TOO_EARLY_FOR_NO_SHOW', message: expect.stringContaining('09:15') });
    // 09:20 is past the grace, but the doctor announced a 30-minute delay: wait until 09:45.
    vi.setSystemTime(new Date('2026-10-30T03:50:00Z'));
    vi.mocked(repo.find).mockResolvedValueOnce(appointment() as never);
    vi.mocked(repo.findSession).mockResolvedValueOnce(session({ delayMinutes: 30, delayReason: 'In surgery' }) as never);
    await expect(appointmentsService.changeStatus(desk, 'appt-1', { status: 'NO_SHOW', reason: null, version: 2 })).rejects.toMatchObject({ code: 'TOO_EARLY_FOR_NO_SHOW', message: expect.stringContaining('09:45') });
    vi.setSystemTime(new Date('2026-10-30T05:00:00Z'));
    vi.mocked(repo.find).mockResolvedValueOnce(appointment() as never);
    await appointmentsService.changeStatus(desk, 'appt-1', { status: 'NO_SHOW', reason: null, version: 2 });
    expect(repo.update).toHaveBeenCalledWith('appt-1', expect.objectContaining({ status: 'NO_SHOW' }), expect.anything(), 2);
  });

  it('keeps the reason when cancelling', async () => {
    vi.mocked(repo.find).mockResolvedValueOnce(appointment() as never);
    await appointmentsService.changeStatus(desk, 'appt-1', { status: 'CANCELLED', reason: 'Patient called to cancel', version: 2 });
    expect(repo.update).toHaveBeenCalledWith('appt-1', expect.objectContaining({ status: 'CANCELLED', cancelReason: 'Patient called to cancel', cancelledAt: NOW }), expect.anything(), 2);
  });
});

describe('rescheduling', () => {
  it('moves a booked visit within the day, keeping its token', async () => {
    vi.mocked(repo.find).mockResolvedValueOnce(appointment() as never);
    await appointmentsService.reschedule(desk, 'appt-1', { date: TODAY, time: '09:45', version: 2, notifyPatient: false });
    expect(repo.takenStarts).toHaveBeenCalledWith('doc-1', TODAY, 'appt-1', expect.anything());
    expect(repo.update).toHaveBeenCalledWith('appt-1', expect.objectContaining({ startAt: new Date('2026-10-30T04:15:00Z'), tokenNumber: 3 }), expect.anything(), 2);
  });

  it('gives a new token on another day, and refuses once the patient has arrived', async () => {
    vi.mocked(repo.find).mockResolvedValueOnce(appointment() as never);
    await appointmentsService.reschedule(desk, 'appt-1', { date: '2026-11-02', time: '09:00', version: 2, notifyPatient: false });
    expect(repo.update).toHaveBeenCalledWith('appt-1', expect.objectContaining({ date: new Date('2026-11-02T00:00:00Z'), tokenNumber: 7 }), expect.anything(), 2);

    vi.mocked(repo.find).mockResolvedValueOnce(appointment({ status: 'CHECKED_IN' }) as never);
    await expect(appointmentsService.reschedule(desk, 'appt-1', { date: TODAY, time: '09:45', version: 2, notifyPatient: false })).rejects.toMatchObject({ code: 'INVALID_STATUS_CHANGE' });
  });
});

describe('messages to the patient', () => {
  it('queues a booking SMS for a scheduled visit, and none when the desk says not to', async () => {
    await appointmentsService.book(desk, booking());
    expect(outboundService.queue).toHaveBeenCalledWith(
      desk,
      expect.objectContaining({ channel: 'SMS', template: 'APPOINTMENT_BOOKED', patientId: 'patient-1', entityType: 'appointment' }),
      expect.anything(),
    );
    vi.mocked(outboundService.queue).mockClear();
    await appointmentsService.book(desk, booking({ notifyPatient: false }));
    expect(outboundService.queue).not.toHaveBeenCalled();
  });

  it('refuses a reminder for a visit that is no longer booked', async () => {
    vi.mocked(repo.find).mockResolvedValueOnce(appointment({ status: 'COMPLETED' }) as never);
    await expect(appointmentsService.remind(desk, 'appt-1')).rejects.toMatchObject({ code: 'INVALID_STATUS_CHANGE' });
  });
});

describe('call next', () => {
  it('calls the lowest waiting token in when the doctor is free', async () => {
    vi.mocked(repo.firstWithStatus).mockResolvedValueOnce(null).mockResolvedValueOnce(appointment({ id: 'appt-2', status: 'CHECKED_IN', tokenNumber: 4 }) as never);
    await appointmentsService.callNext(doctorCtx, 'doc-1');
    expect(repo.lockDoctorDay).toHaveBeenCalledWith('doc-1', TODAY, expect.anything());
    expect(repo.update).toHaveBeenCalledWith('appt-2', expect.objectContaining({ status: 'IN_CONSULTATION', startedAt: NOW }), expect.anything(), 2);
  });

  it('refuses while a patient is still inside, or when nobody is waiting', async () => {
    vi.mocked(repo.firstWithStatus).mockResolvedValueOnce(appointment({ status: 'IN_CONSULTATION' }) as never);
    await expect(appointmentsService.callNext(doctorCtx, 'doc-1')).rejects.toMatchObject({ code: 'DOCTOR_BUSY' });
    vi.mocked(repo.firstWithStatus).mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    await expect(appointmentsService.callNext(doctorCtx, 'doc-1')).rejects.toMatchObject({ code: 'QUEUE_EMPTY' });
  });
});

describe('waiting-room board', () => {
  it('shows first name and last initial only, and is not audited', async () => {
    vi.mocked(repo.queueFor).mockResolvedValueOnce([
      appointment({ status: 'IN_CONSULTATION', tokenNumber: 2, startedAt: NOW }),
      appointment({ id: 'appt-3', status: 'CHECKED_IN', tokenNumber: 5 }),
    ] as never);
    const board = await appointmentsService.queueBoard(desk, {});
    expect(board.doctors[0]).toMatchObject({ now: { tokenNumber: 2, name: 'Asha R.' }, next: [{ tokenNumber: 5, name: 'Asha R.' }], waiting: 1 });
    expect(JSON.stringify(board)).not.toContain('Rao');
    expect(auditService.record).not.toHaveBeenCalled();
  });

  it('falls back to a neutral word when there is no name', () => {
    expect(displayName(null, null)).toBe('Patient');
    expect(displayName('Ramesh', 'kumar')).toBe('Ramesh K.');
  });
});

describe('phone booking (no patient record yet)', () => {
  const phoneBooking = (overrides: Record<string, unknown> = {}) => booking({ patientId: undefined, guestName: 'Ramesh Kumar', guestPhone: '9876543210', channel: 'PHONE', ...overrides });

  it('books with only a name and phone, and keeps them on the appointment', async () => {
    const result = await appointmentsService.book(desk, phoneBooking());
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ patientId: null, guestName: 'Ramesh Kumar', guestPhone: '9876543210', status: 'BOOKED' }), expect.anything());
    expect(result).toMatchObject({ isGuest: true, patient: { id: null, fullName: 'Ramesh Kumar' }, guestPhone: '9876543210' });
    // The confirmation goes to the number given.
    expect(outboundService.queue).toHaveBeenCalledWith(desk, expect.objectContaining({ recipient: '9876543210', template: 'APPOINTMENT_BOOKED' }), expect.anything());
  });

  it('refuses the same caller twice with the same doctor that day', async () => {
    vi.mocked(repo.findOpenForGuest).mockResolvedValueOnce(appointment({ patientId: null, guestName: 'Ramesh Kumar', tokenNumber: 4 }) as never);
    await expect(appointmentsService.book(desk, phoneBooking({ time: '09:45' }))).rejects.toMatchObject({ code: 'ALREADY_BOOKED' });
  });

  it('cannot check in or start a consultation until the patient is registered', async () => {
    vi.mocked(repo.find).mockResolvedValueOnce(appointment({ patientId: null, guestName: 'Ramesh Kumar' }) as never);
    await expect(appointmentsService.changeStatus(desk, 'appt-1', { status: 'CHECKED_IN', reason: null, version: 2 })).rejects.toMatchObject({ code: 'REGISTER_FIRST' });
    vi.mocked(repo.find).mockResolvedValueOnce(appointment({ patientId: null, status: 'CHECKED_IN' }) as never);
    await expect(appointmentsService.beginConsultation(doctorCtx, 'appt-1', {} as never)).rejects.toMatchObject({ code: 'REGISTER_FIRST' });
  });

  it('links the registered patient and checks them in, keeping their token', async () => {
    vi.mocked(repo.find).mockResolvedValueOnce(appointment({ patientId: null, guestName: 'Ramesh Kumar', guestPhone: '9876543210' }) as never);
    await appointmentsService.linkPatient(desk, 'appt-1', { patientId: 'patient-1', version: 2 });
    expect(repo.update).toHaveBeenCalledWith('appt-1', expect.objectContaining({ patientId: 'patient-1', guestName: null, guestPhone: null, status: 'CHECKED_IN' }), expect.anything(), 2);
    expect(repo.setRanks).toHaveBeenCalled();
    expect(auditService.record).toHaveBeenCalledWith(desk, expect.objectContaining({ patientId: 'patient-1' }), expect.anything());
  });

  it('refuses to link twice', async () => {
    vi.mocked(repo.find).mockResolvedValueOnce(appointment() as never);
    await expect(appointmentsService.linkPatient(desk, 'appt-1', { patientId: 'patient-1', version: 2 })).rejects.toMatchObject({ code: 'ALREADY_LINKED' });
  });
});

describe('the waiting line', () => {
  const waiting = (id: string, token: number, startAt: Date | null) => appointment({ id, tokenNumber: token, status: 'CHECKED_IN', startAt });
  const slot = (h: number) => new Date(`2026-10-30T0${h}:00:00Z`);

  it('puts a booked patient ahead of walk-ins, and a walk-in at the end', async () => {
    // Line now: a 10:00 booking, then a walk-in. A 09:30 booking arrives: goes first. A walk-in goes last.
    vi.mocked(repo.waitingLine).mockResolvedValue([waiting('a', 1, slot(4)), waiting('w', 2, null)] as never);
    vi.mocked(repo.find).mockResolvedValueOnce(appointment({ id: 'new', startAt: slot(3) }) as never);
    await appointmentsService.changeStatus(desk, 'new', { status: 'CHECKED_IN', reason: null, version: 2 });
    expect(repo.setRanks).toHaveBeenLastCalledWith(['new', 'a', 'w'], expect.anything());

    const walkIn = appointment({ id: 'walk', kind: 'WALK_IN', startAt: null });
    vi.mocked(repo.find).mockResolvedValueOnce(walkIn as never);
    vi.mocked(repo.update).mockResolvedValueOnce({ ...walkIn, status: 'CHECKED_IN' } as never);
    await appointmentsService.changeStatus(desk, 'walk', { status: 'CHECKED_IN', reason: null, version: 2 });
    expect(repo.setRanks).toHaveBeenLastCalledWith(['a', 'w', 'walk'], expect.anything());
  });

  it('lets the desk send a patient to the front, up or down, and audits it', async () => {
    const line = [waiting('a', 1, null), waiting('b', 2, null), waiting('c', 3, null)];
    vi.mocked(repo.waitingLine).mockResolvedValue(line as never);
    vi.mocked(repo.find).mockResolvedValue(appointment({ id: 'c', status: 'CHECKED_IN', tokenNumber: 3 }) as never);
    await appointmentsService.moveInQueue(desk, 'c', { move: 'FRONT', version: 2 });
    expect(repo.setRanks).toHaveBeenLastCalledWith(['c', 'a', 'b'], expect.anything());
    expect(auditService.record).toHaveBeenCalledWith(desk, expect.objectContaining({ changes: { queuePlace: { from: 3, to: 1 } } }), expect.anything());

    vi.mocked(repo.find).mockResolvedValue(appointment({ id: 'a', status: 'CHECKED_IN', tokenNumber: 1 }) as never);
    await appointmentsService.moveInQueue(desk, 'a', { move: 'DOWN', version: 2 });
    expect(repo.setRanks).toHaveBeenLastCalledWith(['b', 'a', 'c'], expect.anything());
  });

  it('only moves someone who is waiting', async () => {
    vi.mocked(repo.find).mockResolvedValue(appointment({ status: 'BOOKED' }) as never);
    await expect(appointmentsService.moveInQueue(desk, 'appt-1', { move: 'UP', version: 2 })).rejects.toMatchObject({ code: 'NOT_WAITING' });
  });
});

describe('OPD session (decision 0025)', () => {
  const frontDesk = makeCtx(['appointments.read', 'appointments.book', 'appointments.session.manage']);
  const doctorLogin = makeCtx(['appointments.read', 'appointments.consult', 'appointments.session.run']);
  const run = (action: 'START' | 'PAUSE' | 'END', overrides: Record<string, unknown> = {}) => ({ doctorId: 'doc-1', action, confirm: false, version: 0, ...overrides });
  const asDoctor = () => vi.mocked(staffService.staffIdForUser).mockResolvedValue('doc-1');
  beforeEach(() => {
    vi.mocked(staffService.staffIdForUser).mockResolvedValue(null);
    vi.mocked(repo.findSession).mockResolvedValue(null);
    vi.mocked(repo.openFor).mockResolvedValue([]);
    vi.mocked(repo.walkInCount).mockResolvedValue(0);
  });

  it('shows NOT_STARTED with version 0 when nothing is recorded, and the saved status otherwise', async () => {
    expect((await appointmentsService.doctors(desk, TODAY))[0]).toMatchObject({ sessionStatus: 'NOT_STARTED', sessionVersion: 0, delayMinutes: null });
    vi.mocked(repo.sessionsOn).mockResolvedValueOnce([session({ status: 'PAUSED', delayMinutes: 20, delayReason: 'Ward round' })] as never);
    expect((await appointmentsService.doctors(desk, TODAY))[0]).toMatchObject({ sessionStatus: 'PAUSED', delayMinutes: 20, delayReason: 'Ward round', sessionVersion: 2 });
  });

  it('lets the doctor start their own OPD, creating the day row, and audits it', async () => {
    asDoctor();
    const result = await appointmentsService.changeSession(doctorLogin, run('START') as never);
    expect(repo.createSession).toHaveBeenCalledWith(expect.objectContaining({ doctorId: 'doc-1', status: 'IN_PROGRESS', startedAt: NOW, delayMinutes: null }), expect.anything());
    expect(result).toMatchObject({ doctorId: 'doc-1', date: TODAY, sessionStatus: 'IN_PROGRESS' });
    expect(auditService.record).toHaveBeenCalledWith(doctorLogin, expect.objectContaining({ action: 'create', entity: 'opd_session' }), expect.anything());
  });

  it("refuses a doctor running another doctor's OPD; the desk may", async () => {
    vi.mocked(staffService.staffIdForUser).mockResolvedValue('doc-2');
    await expect(appointmentsService.changeSession(doctorLogin, run('START') as never)).rejects.toMatchObject({ status: 403 });
    await appointmentsService.changeSession(frontDesk, run('START') as never);
    expect(repo.createSession).toHaveBeenCalledTimes(1);
  });

  it('cannot start on leave, or with no session today', async () => {
    vi.mocked(staffService.doctorsOn).mockResolvedValue([doctor({ onLeave: true })] as never);
    await expect(appointmentsService.changeSession(frontDesk, run('START') as never)).rejects.toMatchObject({ code: 'DOCTOR_ON_LEAVE' });
    vi.mocked(staffService.doctorsOn).mockResolvedValue([doctor({ sessions: [] })] as never);
    await expect(appointmentsService.changeSession(frontDesk, run('START') as never)).rejects.toMatchObject({ code: 'NO_SESSION_TODAY' });
  });

  it('pauses a running OPD and resumes it, keeping the first start time and clearing the delay', async () => {
    const started = new Date('2026-10-30T02:00:00Z');
    vi.mocked(repo.findSession).mockResolvedValueOnce(session({ status: 'IN_PROGRESS', startedAt: started }) as never);
    await appointmentsService.changeSession(frontDesk, run('PAUSE', { version: 2 }) as never);
    expect(repo.updateSession).toHaveBeenLastCalledWith('sess-1', expect.objectContaining({ status: 'PAUSED', pausedAt: NOW }), expect.anything(), 2);
    vi.mocked(repo.findSession).mockResolvedValueOnce(session({ status: 'PAUSED', startedAt: started, delayMinutes: 10, delayReason: 'Tea' }) as never);
    await appointmentsService.changeSession(frontDesk, run('START', { version: 2 }) as never);
    expect(repo.updateSession).toHaveBeenLastCalledWith('sess-1', expect.objectContaining({ status: 'IN_PROGRESS', startedAt: started, pausedAt: null, delayMinutes: null }), expect.anything(), 2);
  });

  it('refuses a pause before start, any change after the end, and a stale version', async () => {
    await expect(appointmentsService.changeSession(frontDesk, run('PAUSE') as never)).rejects.toMatchObject({ code: 'INVALID_SESSION_CHANGE' });
    vi.mocked(repo.findSession).mockResolvedValueOnce(session({ status: 'ENDED' }) as never);
    await expect(appointmentsService.changeSession(frontDesk, run('START', { version: 2 }) as never)).rejects.toMatchObject({ code: 'SESSION_ENDED' });
    vi.mocked(repo.findSession).mockResolvedValueOnce(session({ status: 'IN_PROGRESS' }) as never);
    await expect(appointmentsService.changeSession(frontDesk, run('PAUSE', { version: 1 }) as never)).rejects.toMatchObject({ code: 'STALE_RECORD' });
  });

  it('asks for confirmation before ending with patients still open, listing them', async () => {
    vi.mocked(repo.findSession).mockResolvedValue(session({ status: 'IN_PROGRESS' }) as never);
    vi.mocked(repo.openFor).mockResolvedValue([
      { id: 'appt-1', patientId: 'patient-1', guestName: null, tokenNumber: 3, status: 'CHECKED_IN' },
      { id: 'appt-2', patientId: null, guestName: 'Ramesh Kumar', tokenNumber: 4, status: 'BOOKED' },
    ] as never);
    await expect(appointmentsService.changeSession(frontDesk, run('END', { version: 2 }) as never)).rejects.toMatchObject({
      code: 'PATIENTS_WAITING',
      details: { patients: [{ tokenNumber: 3, name: 'Asha Rao', status: 'CHECKED_IN' }, { tokenNumber: 4, name: 'Ramesh Kumar', status: 'BOOKED' }] },
    });
    expect(repo.updateSession).not.toHaveBeenCalled();
    await appointmentsService.changeSession(frontDesk, run('END', { version: 2, confirm: true }) as never);
    expect(repo.updateSession).toHaveBeenCalledWith('sess-1', expect.objectContaining({ status: 'ENDED', endedAt: NOW }), expect.anything(), 2);
    vi.mocked(repo.findSession).mockReset();
    vi.mocked(repo.openFor).mockReset();
  });

  it('sets and clears a delay notice, which needs a reason in the schema', async () => {
    await appointmentsService.setDelay(frontDesk, { doctorId: 'doc-1', delayMinutes: 20, delayReason: 'In surgery', version: 0 });
    expect(repo.createSession).toHaveBeenCalledWith(expect.objectContaining({ delayMinutes: 20, delayReason: 'In surgery' }), expect.anything());
    vi.mocked(repo.findSession).mockResolvedValueOnce(session({ delayMinutes: 20, delayReason: 'In surgery' }) as never);
    await appointmentsService.setDelay(frontDesk, { doctorId: 'doc-1', delayMinutes: null, delayReason: 'ignored', version: 2 });
    expect(repo.updateSession).toHaveBeenCalledWith('sess-1', expect.objectContaining({ delayMinutes: null, delayReason: null }), expect.anything(), 2);
    const { opdDelayBody } = await import('./appointments.schemas.ts');
    expect(opdDelayBody.safeParse({ doctorId: '00000000-0000-7000-8000-000000000003', delayMinutes: 10, delayReason: '', version: 0 }).success).toBe(false);
  });

  it('refuses bookings, walk-ins and check-ins once the OPD has ended; allows them before it starts', async () => {
    vi.mocked(repo.findSession).mockResolvedValue(session({ status: 'ENDED' }) as never);
    await expect(appointmentsService.book(desk, booking())).rejects.toMatchObject({ code: 'SESSION_ENDED', message: expect.stringContaining('Dr Meera Iyer has ended OPD') });
    await expect(appointmentsService.book(desk, booking({ kind: 'WALK_IN', time: null }))).rejects.toMatchObject({ code: 'SESSION_ENDED' });
    vi.mocked(repo.find).mockResolvedValueOnce(appointment() as never);
    await expect(appointmentsService.changeStatus(desk, 'appt-1', { status: 'CHECKED_IN', reason: null, version: 2 })).rejects.toMatchObject({ code: 'SESSION_ENDED' });
    expect(repo.create).not.toHaveBeenCalled();
    vi.mocked(repo.findSession).mockReset();
    await appointmentsService.book(desk, booking());
    expect(repo.create).toHaveBeenCalledTimes(1);
  });

  it('caps walk-ins per doctor per day only when a limit is set', async () => {
    vi.mocked(repo.walkInCount).mockResolvedValue(5);
    await appointmentsService.book(desk, booking({ kind: 'WALK_IN', time: null }));
    const before = env.OPD_WALK_IN_LIMIT;
    (env as { OPD_WALK_IN_LIMIT: number }).OPD_WALK_IN_LIMIT = 5;
    try {
      await expect(appointmentsService.book(desk, booking({ kind: 'WALK_IN', time: null }))).rejects.toMatchObject({ code: 'WALK_IN_LIMIT' });
    } finally {
      (env as { OPD_WALK_IN_LIMIT: number }).OPD_WALK_IN_LIMIT = before;
      vi.mocked(repo.walkInCount).mockReset();
    }
  });

  it('starts the OPD when the first patient is called in, and refuses call next while paused', async () => {
    vi.mocked(repo.firstWithStatus).mockResolvedValueOnce(null).mockResolvedValueOnce(appointment({ id: 'appt-2', status: 'CHECKED_IN' }) as never);
    await appointmentsService.callNext(doctorCtx, 'doc-1');
    expect(repo.createSession).toHaveBeenCalledWith(expect.objectContaining({ status: 'IN_PROGRESS', startedAt: NOW }), expect.anything());
    vi.mocked(repo.findSession).mockResolvedValueOnce(session({ status: 'PAUSED' }) as never);
    await expect(appointmentsService.callNext(doctorCtx, 'doc-1')).rejects.toMatchObject({ code: 'SESSION_PAUSED' });
  });

  it("shows the session and delay on the waiting-room board", async () => {
    vi.mocked(repo.sessionsOn).mockResolvedValueOnce([session({ status: 'NOT_STARTED', delayMinutes: 15, delayReason: 'Running late' })] as never);
    const board = await appointmentsService.queueBoard(desk, {});
    expect(board.doctors[0]).toMatchObject({ sessionStatus: 'NOT_STARTED', delayMinutes: 15, delayReason: 'Running late' });
  });

  it("gives the doctor their own day, or null for a login that is not a doctor", async () => {
    expect(await appointmentsService.myOpd(doctorLogin)).toBeNull();
    asDoctor();
    expect(await appointmentsService.myOpd(doctorLogin)).toMatchObject({ id: 'doc-1', sessionStatus: 'NOT_STARTED' });
  });
});

describe('a patient whose death is recorded', () => {
  const deceased = { id: 'patient-1', mrn: 'MRN-2026-000001', fullName: 'Asha Rao', firstName: 'Asha', phone: '+919876543210', deceasedAt: new Date('2026-10-29T10:00:00Z') };

  it('cannot be booked, walked in or checked in', async () => {
    vi.mocked(patientsService.brief).mockResolvedValue(deceased as never);
    await expect(appointmentsService.book(desk, booking())).rejects.toMatchObject({ code: 'PATIENT_DECEASED' });
    await expect(appointmentsService.book(desk, booking({ kind: 'WALK_IN', time: null }))).rejects.toMatchObject({ code: 'PATIENT_DECEASED' });
    vi.mocked(repo.find).mockResolvedValueOnce(appointment() as never);
    await expect(appointmentsService.changeStatus(desk, 'appt-1', { status: 'CHECKED_IN', reason: null, version: 2 })).rejects.toMatchObject({ code: 'PATIENT_DECEASED' });
    expect(repo.create).not.toHaveBeenCalled();
    expect(repo.update).not.toHaveBeenCalled();
    vi.mocked(patientsService.brief).mockReset();
    vi.mocked(patientsService.brief).mockImplementation(async (_ctx: unknown, id: string) => ({ ...deceased, id, deceasedAt: null }) as never);
  });
});

describe('summary', () => {
  it('counts each status for the day and the total', async () => {
    vi.mocked(repo.countsByStatus).mockResolvedValueOnce([
      { status: 'BOOKED', _count: { _all: 4 } },
      { status: 'CHECKED_IN', _count: { _all: 2 } },
      { status: 'COMPLETED', _count: { _all: 130 } },
    ] as never);
    const result = await appointmentsService.summary(desk, { date: TODAY });
    expect(result).toEqual({ date: TODAY, booked: 4, checkedIn: 2, inConsultation: 0, completed: 130, noShow: 0, cancelled: 0, waiting: 2, total: 136 });
  });
});
