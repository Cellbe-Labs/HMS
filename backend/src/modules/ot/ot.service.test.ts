import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeCtx } from '../../test/context.ts';
import { mockDbModule } from '../../test/mock-db.ts';
import { CHECKLIST } from './checklist.ts';

vi.mock('../../database/client.ts', () => mockDbModule());
vi.mock('../../audit/index.ts', () => ({ auditService: { record: vi.fn() } }));
vi.mock('../settings/index.ts', () => ({
  settingsService: {
    nextId: vi.fn(async () => 'SRG-2026-000001'),
    getHospitalSummary: vi.fn(async () => ({ timezone: 'Asia/Kolkata' })),
    listServices: vi.fn(async () => ({ data: [] })),
    pricedServices: vi.fn(async () => new Map([['svc-mesh', { id: 'svc-mesh', code: 'IMP-MESH', name: 'Prolene mesh', isActive: true, priceMinor: 250000, tax: { name: 'GST 12%', rateBasisPoints: 1200 } }]])),
  },
}));
vi.mock('../auth/index.ts', () => ({ usersService: { names: vi.fn(async () => new Map()) } }));
vi.mock('../staff/index.ts', () => ({ staffService: { names: vi.fn(async () => new Map([['surgeon-1', 'Dr Mehta']])) } }));
vi.mock('../ipd/index.ts', () => ({ ipdService: { openAdmissionId: vi.fn(async () => 'adm-1'), runningBillFor: vi.fn(async () => ({ admissionId: 'adm-1', admissionNumber: 'IP-1', billId: 'bill-1' })) } }));
vi.mock('../billing/index.ts', () => ({ billingService: { changeRunningBill: vi.fn(async () => true) } }));
vi.mock('../cssd/index.ts', () => ({
  cssdService: {
    issuedSetsInDate: vi.fn(async () => []),
    setForSurgery: vi.fn(async (_c: unknown, id: string) => ({ id, code: 'LAP-01', name: 'Laparotomy set', cycleId: 'cyc-1', sterileUntil: new Date('2026-12-20T00:00:00Z'), issuedAt: new Date('2026-12-06T03:00:00Z') })),
  },
}));
vi.mock('../patients/index.ts', () => ({
  patientsService: {
    brief: vi.fn(async (_c: unknown, id: string) => ({ id, mrn: 'MRN-1', fullName: 'Asha Rao', deceasedAt: null })),
    briefs: vi.fn(async () => new Map([['patient-1', { id: 'patient-1', mrn: 'MRN-1', fullName: 'Asha Rao' }]])),
    search: vi.fn(async () => ({ data: [] })),
  },
}));

const NOW = new Date('2026-12-06T04:30:00Z');
const theatre = { id: 'ot-1', hospitalId: 'h', branchId: 'b', code: 'OT1', name: 'Main theatre', isActive: true, version: 1, createdAt: NOW, updatedAt: NOW, createdBy: null, updatedBy: null };

const allDone = (phase: keyof typeof CHECKLIST) =>
  Object.fromEntries(Object.keys(CHECKLIST[phase].items).map((k) => [k, { done: true, by: 'u', byName: 'Nurse', at: NOW.toISOString() }]));

function surgery(over: Record<string, unknown> = {}) {
  return {
    id: 's-1', hospitalId: 'h', branchId: 'b', surgeryNumber: 'SRG-2026-000001', patientId: 'patient-1', admissionId: 'adm-1', theatreId: 'ot-1',
    surgeonId: 'surgeon-1', anaesthetistId: null, procedureName: 'Appendicectomy', anaesthesiaType: 'GENERAL', priority: 'ELECTIVE',
    plannedStart: new Date(NOW.getTime() + 3_600_000), plannedMinutes: 90, status: 'SCHEDULED', startedAt: null, completedAt: null,
    cancelledAt: null, cancelReason: null, checklist: {}, findings: null, procedureDone: null, implants: null, bloodLossMl: null,
    complications: null, asaGrade: null, airway: null, anaesthesiaDrugs: null, anaesthesiaStart: null, anaesthesiaEnd: null, notesBy: null,
    version: 1, createdAt: NOW, updatedAt: NOW, createdBy: null, updatedBy: null, addenda: [], items: [], sets: [], ...over,
  };
}

vi.mock('./ot.repository.ts', () => ({
  otRepository: {
    listTheatres: vi.fn(async () => [theatre]),
    findTheatre: vi.fn(async () => theatre),
    findTheatreByCode: vi.fn(async () => null),
    createTheatre: vi.fn(async (d: Record<string, unknown>) => ({ ...theatre, ...d })),
    lockTheatre: vi.fn(),
    overlapping: vi.fn(async () => []),
    createSurgery: vi.fn(async (d: Record<string, unknown>) => surgery(d)),
    findSurgery: vi.fn(async () => surgery()),
    updateSurgery: vi.fn(async (_id: string, d: Record<string, unknown>) => surgery(d)),
    addAddendum: vi.fn(async (d: Record<string, unknown>) => ({ id: 'a-1', createdAt: NOW, ...d })),
    listBetween: vi.fn(async () => [surgery()]),
    addItem: vi.fn(async (d: Record<string, unknown>) => ({ id: 'item-1', ...d })),
    findItem: vi.fn(async () => null),
    removeItem: vi.fn(),
    markItems: vi.fn(),
    addSet: vi.fn(async (d: Record<string, unknown>) => ({ id: 'line-1', ...d })),
    findSet: vi.fn(async () => null),
    setIssueUsedIn: vi.fn(async () => null),
    removeSet: vi.fn(),
  },
}));

const { otService } = await import('./ot.service.ts');
const { otRepository: repo } = await import('./ot.repository.ts');
const { auditService } = await import('../../audit/index.ts');
const { billingService } = await import('../billing/index.ts');
const { ipdService } = await import('../ipd/index.ts');
const { cssdService } = await import('../cssd/index.ts');
const { businessRule } = await import('../../common/errors.ts');

const ctx = makeCtx(['ot.read', 'ot.schedule', 'ot.record']);
const booking = (over: Record<string, unknown> = {}) =>
  ({ patientId: 'patient-1', admissionId: null, theatreId: 'ot-1', surgeonId: 'surgeon-1', anaesthetistId: null, procedureName: 'Appendicectomy', anaesthesiaType: 'GENERAL', priority: 'ELECTIVE', plannedStart: new Date(NOW.getTime() + 3_600_000), plannedMinutes: 90, ...over }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe('booking', () => {
  it('books a theatre under a lock, links the open admission, and audits', async () => {
    const s = await otService.book(ctx, booking());
    expect(repo.lockTheatre).toHaveBeenCalledWith('ot-1', expect.anything());
    expect(repo.createSurgery).toHaveBeenCalledWith(expect.objectContaining({ surgeryNumber: 'SRG-2026-000001', admissionId: 'adm-1' }), expect.anything());
    expect(s.surgeon.name).toBe('Dr Mehta');
    expect(s.plannedEnd).toBe(new Date(NOW.getTime() + 3_600_000 + 90 * 60_000).toISOString());
    expect(auditService.record).toHaveBeenCalledWith(ctx, expect.objectContaining({ action: 'create', patientId: 'patient-1' }), expect.anything());
  });

  it('refuses an overlapping booking in the same theatre', async () => {
    vi.mocked(repo.overlapping).mockResolvedValueOnce([{ id: 's-0', surgeryNumber: 'SRG-2026-000000', plannedStart: NOW, plannedMinutes: 120 }] as never);
    await expect(otService.book(ctx, booking())).rejects.toMatchObject({ code: 'THEATRE_BUSY' });
  });

  it('refuses an elective booking in the past, and the same surgeon as anaesthetist', async () => {
    await expect(otService.book(ctx, booking({ plannedStart: new Date(NOW.getTime() - 3_600_000) }))).rejects.toMatchObject({ code: 'PAST_TIME' });
    await expect(otService.book(ctx, booking({ anaesthetistId: 'surgeon-1' }))).rejects.toMatchObject({ code: 'SAME_PERSON' });
    // An emergency may be entered after it started.
    await expect(otService.book(ctx, booking({ priority: 'EMERGENCY', plannedStart: new Date(NOW.getTime() - 3_600_000) }))).resolves.toBeTruthy();
  });
});

describe('WHO checklist and status', () => {
  it('cannot start until sign in and time out are complete', async () => {
    await expect(otService.setStatus(ctx, 's-1', { status: 'IN_PROGRESS', version: 1 })).rejects.toMatchObject({ code: 'CHECKLIST_INCOMPLETE' });
    vi.mocked(repo.findSurgery).mockResolvedValueOnce(surgery({ checklist: { ...allDone('SIGN_IN'), ...allDone('TIME_OUT') } }) as never);
    await otService.setStatus(ctx, 's-1', { status: 'IN_PROGRESS', version: 1 });
    expect(repo.updateSurgery).toHaveBeenCalledWith('s-1', expect.objectContaining({ status: 'IN_PROGRESS', startedAt: NOW }), 1, expect.anything());
  });

  it('keeps the order: time out after sign in, sign out once started', async () => {
    await expect(otService.tickChecklist(ctx, 's-1', { version: 1, item: 'team_introduced', done: true })).rejects.toMatchObject({ code: 'CHECKLIST_ORDER' });
    await expect(otService.tickChecklist(ctx, 's-1', { version: 1, item: 'counts_correct', done: true })).rejects.toMatchObject({ code: 'CHECKLIST_ORDER' });
    await otService.tickChecklist(ctx, 's-1', { version: 1, item: 'identity_confirmed', done: true });
    expect(repo.updateSurgery).toHaveBeenCalledWith('s-1', expect.objectContaining({ checklist: { identity_confirmed: expect.objectContaining({ done: true, by: ctx.user.id }) } }), 1, expect.anything());
  });

  it('cannot complete without sign out and an operative note', async () => {
    vi.mocked(repo.findSurgery).mockResolvedValueOnce(surgery({ status: 'IN_PROGRESS' }) as never);
    await expect(otService.setStatus(ctx, 's-1', { status: 'COMPLETED', version: 1 })).rejects.toMatchObject({ code: 'CHECKLIST_INCOMPLETE' });
    vi.mocked(repo.findSurgery).mockResolvedValueOnce(surgery({ status: 'IN_PROGRESS', checklist: allDone('SIGN_OUT') }) as never);
    await expect(otService.setStatus(ctx, 's-1', { status: 'COMPLETED', version: 1 })).rejects.toMatchObject({ code: 'NOTES_MISSING' });
  });

  it('cancels only a scheduled surgery, and checks the version', async () => {
    vi.mocked(repo.findSurgery).mockResolvedValueOnce(surgery({ status: 'IN_PROGRESS' }) as never);
    await expect(otService.setStatus(ctx, 's-1', { status: 'CANCELLED', version: 1, reason: 'Unfit' })).rejects.toMatchObject({ code: 'INVALID_STATUS_CHANGE' });
    await expect(otService.setStatus(ctx, 's-1', { status: 'CANCELLED', version: 4, reason: 'Unfit' })).rejects.toMatchObject({ status: 409 });
  });
});

describe('notes', () => {
  it('locks notes after completion; addenda only then', async () => {
    vi.mocked(repo.findSurgery).mockResolvedValueOnce(surgery({ status: 'COMPLETED' }) as never);
    await expect(otService.saveNotes(ctx, 's-1', { version: 1, procedureDone: 'x' } as never)).rejects.toMatchObject({ code: 'NOTES_LOCKED' });
    await expect(otService.addAddendum(ctx, 's-1', 'Late note')).rejects.toMatchObject({ code: 'NOT_COMPLETED' });
    vi.mocked(repo.findSurgery).mockResolvedValue(surgery({ status: 'COMPLETED' }) as never);
    await otService.addAddendum(ctx, 's-1', 'Drain removed day 2');
    expect(repo.addAddendum).toHaveBeenCalledWith(expect.objectContaining({ surgeryId: 's-1', note: 'Drain removed day 2', authorId: ctx.user.id }), expect.anything());
  });
});

const item = (over: Record<string, unknown> = {}) => ({
  id: 'item-1', surgeryId: 's-1', kind: 'IMPLANT', code: 'IMP-MESH', name: 'Prolene mesh', quantity: 1, unitPriceMinor: 250000, taxName: 'GST 12%', taxRateBasisPoints: 1200,
  implantSerial: 'SN-9', implantBatch: null, billId: null, chargedAt: null, chargeNote: null, createdAt: NOW, deletedAt: null, ...over,
});
const ready = (over: Record<string, unknown> = {}) =>
  surgery({ status: 'IN_PROGRESS', procedureDone: 'Hernia repair', checklist: { ...allDone('SIGN_IN'), ...allDone('TIME_OUT'), ...allDone('SIGN_OUT') }, ...over });

describe('consumables and implants', () => {
  beforeEach(() => vi.mocked(repo.findSurgery).mockResolvedValue(surgery() as never));
  it('adds a line priced from the service master, only before completion', async () => {
    await otService.addItem(ctx, 's-1', { kind: 'IMPLANT', serviceId: 'svc-mesh', code: null, name: null, quantity: 1, unitPriceMinor: null, implantSerial: 'SN-9', implantBatch: 'B1' });
    expect(repo.addItem).toHaveBeenCalledWith(expect.objectContaining({ code: 'IMP-MESH', unitPriceMinor: 250000, taxRateBasisPoints: 1200, implantSerial: 'SN-9' }), expect.anything());
    vi.mocked(repo.findSurgery).mockResolvedValueOnce(surgery({ status: 'COMPLETED' }) as never);
    await expect(otService.addItem(ctx, 's-1', { kind: 'CONSUMABLE', serviceId: null, code: 'GAUZE', name: 'Gauze', quantity: 2, unitPriceMinor: null, implantSerial: null, implantBatch: null })).rejects.toMatchObject({ code: 'SURGERY_CLOSED' });
  });

  it('keeps a line with no price found, with a note, instead of failing', async () => {
    await otService.addItem(ctx, 's-1', { kind: 'CONSUMABLE', serviceId: null, code: 'GAUZE', name: 'Gauze', quantity: 2, unitPriceMinor: null, implantSerial: null, implantBatch: null });
    expect(repo.addItem).toHaveBeenCalledWith(expect.objectContaining({ unitPriceMinor: null, chargeNote: expect.stringContaining('No price') }), expect.anything());
  });

  it('charges priced lines to the running bill on completion for an admitted patient', async () => {
    vi.mocked(repo.findSurgery).mockResolvedValueOnce(ready({ items: [item(), item({ id: 'item-2', unitPriceMinor: null, code: 'GAUZE', name: 'Gauze' })] }) as never);
    await otService.setStatus(ctx, 's-1', { status: 'COMPLETED', version: 1 });
    expect(billingService.changeRunningBill).toHaveBeenCalledWith(
      ctx, 'bill-1',
      expect.objectContaining({ add: [expect.objectContaining({ code: 'IMP-MESH', quantity: 1, unitPriceMinor: 250000, tax: { name: 'GST 12%', rateBasisPoints: 1200 } })] }),
      expect.anything(),
    );
    expect(repo.markItems).toHaveBeenCalledWith(['item-1'], expect.objectContaining({ billId: 'bill-1' }), expect.anything());
    expect(repo.markItems).toHaveBeenCalledWith(['item-2'], expect.objectContaining({ chargeNote: expect.stringContaining('No price') }), expect.anything());
  });

  it('does not charge an outpatient surgery; notes why', async () => {
    vi.mocked(ipdService.runningBillFor).mockResolvedValueOnce(null);
    vi.mocked(repo.findSurgery).mockResolvedValueOnce(ready({ admissionId: null, items: [item()] }) as never);
    await otService.setStatus(ctx, 's-1', { status: 'COMPLETED', version: 1 });
    expect(billingService.changeRunningBill).not.toHaveBeenCalled();
    expect(repo.markItems).toHaveBeenCalledWith(['item-1'], expect.objectContaining({ chargeNote: expect.stringContaining('not admitted') }), expect.anything());
  });
});

describe('CSSD sets used', () => {
  const line = { id: 'line-1', surgeryId: 's-1', setId: 'set-1', setCode: 'LAP-01', setName: 'Laparotomy set', cycleId: 'cyc-1', sterileUntil: new Date('2026-12-20T00:00:00Z'), issuedAt: NOW, createdBy: null, createdAt: NOW };

  it('records an issued, in-date set with its cycle, and shows it on the surgery', async () => {
    vi.mocked(repo.findSurgery).mockResolvedValueOnce(surgery() as never).mockResolvedValueOnce(surgery({ sets: [line] }) as never);
    const s = await otService.addSet(ctx, 's-1', 'set-1');
    expect(cssdService.setForSurgery).toHaveBeenCalledWith(ctx, 'set-1', expect.anything());
    expect(repo.addSet).toHaveBeenCalledWith(expect.objectContaining({ surgeryId: 's-1', setId: 'set-1', setCode: 'LAP-01', cycleId: 'cyc-1' }), expect.anything());
    expect(s.sets).toEqual([expect.objectContaining({ setId: 'set-1', code: 'LAP-01', cycleId: 'cyc-1' })]);
    expect(auditService.record).toHaveBeenCalledWith(ctx, expect.objectContaining({ entity: 'ot_surgery_set', patientId: 'patient-1' }), expect.anything());
  });

  it('refuses a set CSSD has not issued, or one past its sterile date', async () => {
    vi.mocked(cssdService.setForSurgery).mockRejectedValueOnce(businessRule('SET_NOT_ISSUED', 'x'));
    await expect(otService.addSet(ctx, 's-1', 'set-1')).rejects.toMatchObject({ code: 'SET_NOT_ISSUED' });
    vi.mocked(cssdService.setForSurgery).mockRejectedValueOnce(businessRule('SET_EXPIRED', 'x'));
    await expect(otService.addSet(ctx, 's-1', 'set-1')).rejects.toMatchObject({ code: 'SET_EXPIRED' });
    expect(repo.addSet).not.toHaveBeenCalled();
  });

  it('uses one issue of a set in one surgery only, and nothing after completion', async () => {
    vi.mocked(repo.setIssueUsedIn).mockResolvedValueOnce({ surgeryId: 's-other' });
    await expect(otService.addSet(ctx, 's-1', 'set-1')).rejects.toMatchObject({ code: 'SET_ALREADY_USED' });
    vi.mocked(repo.findSurgery).mockResolvedValueOnce(surgery({ status: 'COMPLETED' }) as never);
    await expect(otService.addSet(ctx, 's-1', 'set-1')).rejects.toMatchObject({ code: 'SURGERY_CLOSED' });
    expect(repo.addSet).not.toHaveBeenCalled();
  });

  it('removes a set recorded by mistake, keeping the line', async () => {
    vi.mocked(repo.findSet).mockResolvedValueOnce(line as never);
    await otService.removeSet(ctx, 's-1', 'line-1');
    expect(repo.removeSet).toHaveBeenCalledWith('line-1', ctx.user.id, expect.anything());
    await expect(otService.removeSet(ctx, 's-1', 'missing')).rejects.toMatchObject({ status: 404 });
  });
});
