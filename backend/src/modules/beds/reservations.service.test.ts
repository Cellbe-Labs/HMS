import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeCtx } from '../../test/context.ts';
import { mockDbModule, tx } from '../../test/mock-db.ts';

vi.mock('../../database/client.ts', () => mockDbModule());
vi.mock('../../audit/index.ts', () => ({ auditService: { record: vi.fn() } }));
vi.mock('../patients/index.ts', () => ({
  patientsService: {
    brief: vi.fn(async (_ctx: unknown, id: string) => ({ id, mrn: 'MRN-1', fullName: 'Asha Rao', gender: 'FEMALE' })),
    briefs: vi.fn(async (_ctx: unknown, ids: string[]) => new Map(ids.map((id) => [id, { id, mrn: 'MRN-1', fullName: 'Asha Rao' }]))),
  },
}));
vi.mock('../settings/index.ts', () => ({
  settingsService: { getHospitalSummary: vi.fn(async () => ({ timezone: 'Asia/Kolkata' })) },
}));
vi.mock('./beds.repository.ts', () => ({
  bedsRepository: {
    findBedById: vi.fn(),
    conditionalUpdateBedStatus: vi.fn(),
    lockReservationPatient: vi.fn(),
    createReservation: vi.fn(),
    findReservation: vi.fn(),
    findHeldForPatient: vi.fn(),
    listOverdue: vi.fn(),
    closeReservation: vi.fn(),
    listReservations: vi.fn(),
    findTariffForBedTypeAndDate: vi.fn(),
  },
}));

import { auditService } from '../../audit/index.ts';
import { bedsRepository as repo } from './beds.repository.ts';
import { bedsService } from './beds.service.ts';

const ctx = makeCtx(['beds.reserve']);
const FUTURE = '2099-01-10';

function bed(over: Record<string, unknown> = {}) {
  return { id: 'bed-1', code: 'G-01', bedType: 'GENERAL', status: 'FREE', isActive: true, room: { ward: { name: 'General', gender: null } }, assignments: [], ...over } as any;
}

function reservation(over: Record<string, unknown> = {}) {
  return {
    id: 'res-1',
    patientId: 'pat-1',
    bedId: 'bed-1',
    bed: { code: 'G-01', room: { ward: { name: 'General' } } },
    bedType: 'GENERAL',
    plannedDate: new Date(`${FUTURE}T00:00:00Z`),
    expiresAt: new Date('2099-01-10T18:30:00Z'),
    reason: 'Planned surgery',
    status: 'HELD',
    admissionId: null,
    closedAt: null,
    releaseReason: null,
    createdAt: new Date('2098-12-01T00:00:00Z'),
    version: 1,
    ...over,
  } as any;
}

const input = { patientId: 'pat-1', bedId: 'bed-1', bedType: null, plannedDate: FUTURE, expiresAt: null, reason: 'Planned surgery' };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(repo.listOverdue).mockResolvedValue([]);
  vi.mocked(repo.findHeldForPatient).mockResolvedValue(null);
  vi.mocked(repo.conditionalUpdateBedStatus).mockResolvedValue(1);
  vi.mocked(repo.closeReservation).mockResolvedValue(1);
  vi.mocked(repo.createReservation).mockResolvedValue(reservation());
});

describe('reserve', () => {
  it('holds a free bed: the bed becomes RESERVED and the hold is audited', async () => {
    vi.mocked(repo.findBedById).mockResolvedValue(bed());
    const res = await bedsService.reserve(ctx, input);
    expect(repo.conditionalUpdateBedStatus).toHaveBeenCalledWith(ctx.user.branchId, 'bed-1', 'FREE', 'RESERVED', tx);
    expect(repo.createReservation).toHaveBeenCalledWith(expect.objectContaining({ bedId: 'bed-1', bedType: 'GENERAL', patientId: 'pat-1' }), tx);
    expect(res.data).toMatchObject({ status: 'HELD', bedCode: 'G-01', patientName: 'Asha Rao', plannedDate: FUTURE });
    expect(auditService.record).toHaveBeenCalledWith(ctx, expect.objectContaining({ action: 'create', entity: 'bed_reservation', patientId: 'pat-1' }), tx);
  });

  it('cannot reserve an occupied bed', async () => {
    vi.mocked(repo.findBedById).mockResolvedValue(bed({ status: 'OCCUPIED' }));
    await expect(bedsService.reserve(ctx, input)).rejects.toMatchObject({ code: 'BED_OCCUPIED' });
    expect(repo.createReservation).not.toHaveBeenCalled();
  });

  it('cannot reserve a bed already reserved or being cleaned', async () => {
    vi.mocked(repo.findBedById).mockResolvedValue(bed({ status: 'RESERVED' }));
    await expect(bedsService.reserve(ctx, input)).rejects.toMatchObject({ code: 'BED_NOT_FREE' });
  });

  it('refuses when another desk takes the bed at the same moment', async () => {
    vi.mocked(repo.findBedById).mockResolvedValue(bed());
    vi.mocked(repo.conditionalUpdateBedStatus).mockResolvedValue(0);
    await expect(bedsService.reserve(ctx, input)).rejects.toMatchObject({ status: 409 });
    expect(repo.createReservation).not.toHaveBeenCalled();
  });

  it('refuses to hold a bed for a deceased patient', async () => {
    const { patientsService } = await import('../patients/index.ts');
    vi.mocked(patientsService.brief).mockResolvedValueOnce({ id: 'patient-1', mrn: 'MRN-1', fullName: 'Asha Rao', gender: 'FEMALE', deceasedAt: new Date() } as never);
    await expect(bedsService.reserve(ctx, input)).rejects.toMatchObject({ code: 'PATIENT_DECEASED' });
    expect(repo.createReservation).not.toHaveBeenCalled();
  });

  it('allows one held reservation per patient', async () => {
    vi.mocked(repo.findHeldForPatient).mockResolvedValue(reservation());
    await expect(bedsService.reserve(ctx, input)).rejects.toMatchObject({ code: 'ALREADY_RESERVED' });
  });

  it('can hold only a bed type, without touching the board', async () => {
    vi.mocked(repo.createReservation).mockResolvedValue(reservation({ bedId: null, bed: null, bedType: 'PRIVATE' }));
    const res = await bedsService.reserve(ctx, { ...input, bedId: null, bedType: 'PRIVATE' });
    expect(repo.conditionalUpdateBedStatus).not.toHaveBeenCalled();
    expect(res.data).toMatchObject({ bedId: null, bedCode: null, bedType: 'PRIVATE' });
  });

  it('expires at the end of the planned day in the hospital time zone by default', async () => {
    vi.mocked(repo.findBedById).mockResolvedValue(bed());
    await bedsService.reserve(ctx, input);
    // 11 Jan 00:00 in India is 10 Jan 18:30 UTC.
    expect(repo.createReservation).toHaveBeenCalledWith(expect.objectContaining({ expiresAt: new Date('2099-01-10T18:30:00.000Z') }), tx);
  });

  it('refuses a planned date in the past', async () => {
    await expect(bedsService.reserve(ctx, { ...input, plannedDate: '2020-01-01' })).rejects.toMatchObject({ code: 'EXPIRY_IN_PAST' });
  });
});

describe('expiry', () => {
  it('expires overdue holds and frees their beds', async () => {
    vi.mocked(repo.listOverdue).mockResolvedValue([reservation({ id: 'old', expiresAt: new Date('2020-01-01') })]);
    const count = await bedsService.expireOverdue(ctx, new Date(), tx as never);
    expect(count).toBe(1);
    expect(repo.closeReservation).toHaveBeenCalledWith('old', 1, expect.objectContaining({ status: 'EXPIRED' }), tx);
    expect(repo.conditionalUpdateBedStatus).toHaveBeenCalledWith(ctx.user.branchId, 'bed-1', 'RESERVED', 'FREE', tx);
    expect(auditService.record).toHaveBeenCalledWith(ctx, expect.objectContaining({ entity: 'bed_reservation', entityId: 'old' }), tx);
  });

  it('runs before the list is read', async () => {
    vi.mocked(repo.listReservations).mockResolvedValue({ rows: [reservation()], total: 1 });
    const res = await bedsService.listReservations(ctx, { page: 1, pageSize: 25, sort: undefined });
    expect(repo.listOverdue).toHaveBeenCalled();
    expect(res.meta.total).toBe(1);
  });
});

describe('release', () => {
  it('releases a held reservation and frees its bed', async () => {
    vi.mocked(repo.findReservation).mockResolvedValueOnce(reservation()).mockResolvedValueOnce(reservation({ status: 'RELEASED' }));
    const res = await bedsService.releaseReservation(ctx, 'res-1', { version: 1, reason: 'Surgery postponed' });
    expect(repo.closeReservation).toHaveBeenCalledWith('res-1', 1, expect.objectContaining({ status: 'RELEASED', releaseReason: 'Surgery postponed' }), tx);
    expect(repo.conditionalUpdateBedStatus).toHaveBeenCalledWith(ctx.user.branchId, 'bed-1', 'RESERVED', 'FREE', tx);
    expect(res.data.status).toBe('RELEASED');
  });

  it('refuses a stale version', async () => {
    vi.mocked(repo.findReservation).mockResolvedValue(reservation({ version: 2 }));
    await expect(bedsService.releaseReservation(ctx, 'res-1', { version: 1, reason: null })).rejects.toMatchObject({ code: 'STALE_RECORD' });
    expect(repo.closeReservation).not.toHaveBeenCalled();
  });

  it('refuses one no longer held', async () => {
    vi.mocked(repo.findReservation).mockResolvedValue(reservation({ status: 'USED' }));
    await expect(bedsService.releaseReservation(ctx, 'res-1', { version: 1, reason: null })).rejects.toMatchObject({ code: 'RESERVATION_NOT_HELD' });
  });
});

describe('useReservationOnAdmit', () => {
  it('marks the held reservation USED with the admission and frees the bed for assignment', async () => {
    vi.mocked(repo.findHeldForPatient).mockResolvedValue(reservation());
    const used = await bedsService.useReservationOnAdmit(ctx, { patientId: 'pat-1', admissionId: 'adm-1' }, tx as never);
    expect(used).toBe('res-1');
    expect(repo.closeReservation).toHaveBeenCalledWith('res-1', 1, expect.objectContaining({ status: 'USED', admissionId: 'adm-1' }), tx);
    expect(repo.conditionalUpdateBedStatus).toHaveBeenCalledWith(ctx.user.branchId, 'bed-1', 'RESERVED', 'FREE', tx);
  });

  it('expires a hold whose time is over instead of using it', async () => {
    vi.mocked(repo.findHeldForPatient).mockResolvedValue(reservation({ expiresAt: new Date('2020-01-01') }));
    const used = await bedsService.useReservationOnAdmit(ctx, { patientId: 'pat-1', admissionId: 'adm-1' }, tx as never);
    expect(used).toBeNull();
    expect(repo.closeReservation).toHaveBeenCalledWith('res-1', 1, expect.objectContaining({ status: 'EXPIRED' }), tx);
  });

  it('does nothing when the patient has no hold', async () => {
    expect(await bedsService.useReservationOnAdmit(ctx, { patientId: 'pat-1', admissionId: 'adm-1' }, tx as never)).toBeNull();
    expect(repo.closeReservation).not.toHaveBeenCalled();
  });
});
