import { auditService, diffChanges } from '../../audit/index.ts';
import { publish } from '../../common/events.ts';
import { businessRule, conflict, notFound } from '../../common/errors.ts';
import { assertVersion, staleRecord } from '../../common/optimistic-lock.ts';
import { toPage } from '../../common/pagination.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { dayRangeIn, todayIn } from '../../common/time-zone.ts';
import { prisma, type Db } from '../../database/client.ts';
import type { BedStatus, BedType, WardGender } from '../../database/generated/client.ts';
import { patientsService } from '../patients/index.ts';
import { settingsService } from '../settings/index.ts';
import { bedsRepository as repo } from './beds.repository.ts';
import { countRoomCharges } from './room-charges.ts';
import type {
  CreateBedsBulkInput,
  CreateFloorInput,
  CreateReservationInput,
  ListReservationsQuery,
  ReleaseReservationInput,
  UpdateFloorInput,
  UpdateRoomInput,
} from './beds.schemas.ts';

const stamp = (ctx: AuthedContext) => ({ createdBy: ctx.user.id, updatedBy: ctx.user.id });
const scope = (ctx: AuthedContext) => ({ hospitalId: ctx.user.hospitalId, branchId: ctx.user.branchId });

// The floor a ward is on: its floor record, else the old free-text floor, else none.
type WardFloorRow = { floor: string | null; floorId: string | null; floorRef?: { name: string } | null };
const floorName = (w: WardFloorRow) => w.floorRef?.name ?? w.floor ?? null;

type WardRow = NonNullable<Awaited<ReturnType<typeof repo.findWardById>>>;
function toWard(w: WardRow) {
  return {
    id: w.id,
    name: w.name,
    code: w.code,
    floorId: w.floorId ?? null,
    floor: floorName(w),
    description: w.description,
    gender: w.gender ?? null,
    isActive: w.isActive,
    roomCount: w.rooms.length,
    bedCount: w.rooms.reduce((acc: number, r) => acc + (r._count?.beds ?? 0), 0),
    rooms: w.rooms.map((r) => ({
      id: r.id,
      wardId: r.wardId,
      name: r.name,
      code: r.code,
      roomType: r.roomType,
      isActive: r.isActive,
      bedCount: r._count?.beds ?? 0,
    })),
  };
}

// Next free bed codes in a room: <prefix>-A, <prefix>-B, ... skipping codes already used.
export function nextBedCodes(prefix: string, count: number, taken: Iterable<string>) {
  const used = new Set(taken);
  const codes: string[] = [];
  for (let i = 0; i < 26 && codes.length < count; i++) {
    const code = `${prefix}-${String.fromCharCode(65 + i)}`;
    if (!used.has(code)) codes.push(code);
  }
  return codes;
}

const GENDER_WORD: Record<WardGender, string> = { MALE: 'male', FEMALE: 'female' };

// A ward kept for one gender takes only patients of that gender. A patient whose gender is
// OTHER or not known yet (an unidentified emergency arrival) is not held back: the desk decides.
async function assertWardSuits(ctx: AuthedContext, bedId: string, patientId: string, tx: Db) {
  const bed = await repo.findBedById(ctx.user.branchId, bedId, tx);
  const wardGender = bed?.room.ward.gender;
  if (!bed || !wardGender) return;
  const patient = await patientsService.brief(ctx, patientId, tx);
  if ((patient.gender === 'MALE' || patient.gender === 'FEMALE') && patient.gender !== wardGender) {
    throw businessRule(
      'WARD_GENDER',
      `${bed.room.ward.name} is for ${GENDER_WORD[wardGender]} patients only. Choose a bed in another ward.`,
    );
  }
}

type ReservationRow = NonNullable<Awaited<ReturnType<typeof repo.findReservation>>>;
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

function toReservation(r: ReservationRow, patient?: { fullName: string; mrn: string }) {
  return {
    id: r.id,
    patientId: r.patientId,
    patientName: patient?.fullName ?? 'Unknown patient',
    mrn: patient?.mrn ?? '',
    bedId: r.bedId,
    bedCode: r.bed?.code ?? null,
    wardName: r.bed?.room.ward.name ?? null,
    bedType: r.bedType,
    plannedDate: isoDay(r.plannedDate),
    expiresAt: r.expiresAt.toISOString(),
    reason: r.reason,
    status: r.status,
    admissionId: r.admissionId,
    closedAt: r.closedAt ? r.closedAt.toISOString() : null,
    releaseReason: r.releaseReason,
    createdAt: r.createdAt.toISOString(),
    version: r.version,
  };
}

const CLOSE_WORDS = { USED: 'Used at admission', RELEASED: 'Released', EXPIRED: 'Expired' } as const;

// Closes a held reservation (only if still held at the version read) and gives its bed back to
// the board. A bed staff have since changed by hand is left as it is. Audited.
async function closeHeld(
  ctx: AuthedContext,
  r: { id: string; version: number; bedId: string | null; patientId: string },
  data: { status: 'USED' | 'RELEASED' | 'EXPIRED'; admissionId?: string; releaseReason?: string | null },
  now: Date,
  tx: Db,
) {
  const closed = await repo.closeReservation(r.id, r.version, { ...data, closedAt: now, updatedBy: ctx.user.id }, tx);
  if (closed === 0) return false;
  if (r.bedId) await repo.conditionalUpdateBedStatus(ctx.user.branchId, r.bedId, 'RESERVED', 'FREE', tx);
  await auditService.record(
    ctx,
    {
      action: 'update',
      entity: 'bed_reservation',
      entityId: r.id,
      patientId: r.patientId,
      summary: `${CLOSE_WORDS[data.status]}: bed reservation${data.releaseReason ? ` (${data.releaseReason})` : ''}`,
      changes: { status: { from: 'HELD', to: data.status } },
    },
    tx,
  );
  return true;
}

export interface BedBoardSummaryResponse {
  total: number;
  free: number;
  occupied: number;
  cleaning: number;
  reserved: number;
  blocked: number;
  floors: { key: string; name: string; free: number; total: number; wards: { wardId: string; wardName: string; free: number; total: number }[] }[];
}

export const bedsService = {
  // ---- For reports (read-only aggregates) ----

  // Active beds now, counted by ward and status.
  async occupancyCounts(ctx: AuthedContext) {
    const rows = await repo.countByWardAndStatus(ctx.user.branchId);
    return rows.map((r) => ({ wardId: r.wardId, wardName: r.wardName, status: r.status as BedStatus, count: Number(r.count) }));
  },

  // What the bed board header shows: totals by state, and free of total per floor and ward.
  async boardSummary(ctx: AuthedContext): Promise<{ data: BedBoardSummaryResponse }> {
    const rows = await repo.countForBoard(ctx.user.branchId);
    const totals = { FREE: 0, OCCUPIED: 0, CLEANING: 0, RESERVED: 0, BLOCKED: 0 };
    type Ward = { wardId: string; wardName: string; free: number; total: number };
    const floors = new Map<string, { key: string; name: string; sortOrder: number | null; free: number; total: number; wards: Map<string, Ward> }>();
    for (const r of rows) {
      const count = Number(r.count);
      const state = r.state as keyof typeof totals;
      totals[state] += count;
      const floor = floors.get(r.floorKey) ?? { key: r.floorKey, name: r.floorName, sortOrder: r.sortOrder, free: 0, total: 0, wards: new Map<string, Ward>() };
      floors.set(r.floorKey, floor);
      const ward = floor.wards.get(r.wardId) ?? { wardId: r.wardId, wardName: r.wardName, free: 0, total: 0 };
      floor.wards.set(r.wardId, ward);
      floor.total += count;
      ward.total += count;
      if (state === 'FREE') {
        floor.free += count;
        ward.free += count;
      }
    }
    const order = (f: { key: string; sortOrder: number | null; name: string }) => (f.key === 'none' ? Infinity : (f.sortOrder ?? 1000));
    return {
      data: {
        total: Object.values(totals).reduce((a, b) => a + b, 0),
        free: totals.FREE,
        occupied: totals.OCCUPIED,
        cleaning: totals.CLEANING,
        reserved: totals.RESERVED,
        blocked: totals.BLOCKED,
        floors: [...floors.values()]
          .sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name, undefined, { numeric: true }))
          .map((f) => ({
            key: f.key,
            name: f.name,
            free: f.free,
            total: f.total,
            wards: [...f.wards.values()].sort((a, b) => a.wardName.localeCompare(b.wardName)),
          })),
      },
    };
  },

  // ---- Beds & Bed Board -----------------------------------------------------

  async listBeds(
    ctx: AuthedContext,
    filter: { wardId?: string; floorId?: string; bedType?: BedType; status?: BedStatus; search?: string },
  ) {
    const beds = await repo.listBeds(ctx.user.branchId, filter);

    // Collect patient IDs from active assignments
    const patientIds = beds
      .map((b) => b.assignments[0]?.patientId)
      .filter((id): id is string => Boolean(id));

    const patientMap = new Map<string, { id: string; uhid: string; name: string }>();
    if (patientIds.length > 0) {
      const briefs = await patientsService.briefs(ctx, patientIds);
      for (const [id, p] of briefs.entries()) {
        patientMap.set(id, {
          id: p.id,
          uhid: p.mrn,
          name: p.fullName,
        });
      }
    }

    return {
      data: beds.map((b) => {
        const activeAssignment = b.assignments[0];
        let occupant:
          | {
              admissionId: string;
              patientId: string;
              patientName: string;
              uhid: string;
              gender?: string;
              age?: string;
              admittedAt: string;
            }
          | undefined;

        if (activeAssignment) {
          const patient = patientMap.get(activeAssignment.patientId);
          occupant = {
            admissionId: activeAssignment.admissionId,
            patientId: activeAssignment.patientId,
            patientName: patient?.name ?? 'Unknown Patient',
            uhid: patient?.uhid ?? '',
            admittedAt: activeAssignment.from.toISOString(),
          };
        }

        return {
          id: b.id,
          code: b.code,
          bedType: b.bedType,
          status: b.status,
          notes: b.notes,
          wardId: b.room.wardId,
          wardName: b.room.ward.name,
          wardGender: b.room.ward.gender ?? null,
          wardFloor: floorName(b.room.ward),
          wardFloorId: b.room.ward.floorId ?? null,
          roomCode: b.room.code,
          roomType: b.room.roomType ?? null,
          roomId: b.roomId,
          roomName: b.room.name,
          isActive: b.isActive,
          occupant,
        };
      }),
    };
  },

  async getBed(ctx: AuthedContext, id: string) {
    const bed = await repo.findBedById(ctx.user.branchId, id);
    if (!bed) throw notFound('Bed');

    const activeAssignment = bed.assignments[0];
    let assignmentDetail:
      | {
          id: string;
          bedId: string;
          admissionId: string;
          patientId: string;
          patientName: string;
          uhid: string;
          from: string;
          to: string | null;
          notes: string | null;
        }
      | undefined;

    if (activeAssignment) {
      const patient = await patientsService.brief(ctx, activeAssignment.patientId).catch(() => null);
      assignmentDetail = {
        id: activeAssignment.id,
        bedId: activeAssignment.bedId,
        admissionId: activeAssignment.admissionId,
        patientId: activeAssignment.patientId,
        patientName: patient?.fullName ?? 'Unknown Patient',
        uhid: patient?.mrn ?? '',
        from: activeAssignment.from.toISOString(),
        to: activeAssignment.to ? activeAssignment.to.toISOString() : null,
        notes: activeAssignment.notes,
      };
    }

    await auditService.record(ctx, {
      action: 'read',
      entity: 'bed',
      entityId: bed.id,
      patientId: activeAssignment?.patientId,
      summary: `Viewed bed ${bed.code}`,
    });

    return {
      data: {
        id: bed.id,
        code: bed.code,
        bedType: bed.bedType,
        status: bed.status,
        notes: bed.notes,
        wardId: bed.room.wardId,
        wardName: bed.room.ward.name,
        wardGender: bed.room.ward.gender ?? null,
        roomId: bed.roomId,
        roomName: bed.room.name,
        isActive: bed.isActive,
        version: bed.version,
        activeAssignment: assignmentDetail,
      },
    };
  },

  async bedsBriefs(branchId: string, ids: string[]) {
    const beds = await repo.findBedsByIds(branchId, ids);
    return new Map(
      beds.map((b) => [
        b.id,
        {
          id: b.id,
          code: b.code,
          bedType: b.bedType,
          status: b.status,
          roomId: b.roomId,
          roomName: b.room.name,
          wardId: b.room.wardId,
          wardName: b.room.ward.name,
          wardGender: b.room.ward.gender ?? null,
        },
      ]),
    );
  },

  async updateStatus(
    ctx: AuthedContext,
    id: string,
    input: { status: 'FREE' | 'RESERVED' | 'CLEANING'; notes?: string | null },
  ) {
    const bed = await repo.findBedById(ctx.user.branchId, id);
    if (!bed) throw notFound('Bed');

    if (bed.status === 'OCCUPIED') {
      throw businessRule(
        'BED_OCCUPIED',
        'Cannot directly change the status of an occupied bed. Release or transfer the patient via IPD.',
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      // A bed held for a planned admission: changing it by hand ends that hold first, so the
      // reservation does not stay "held" on a bed that is free for someone else.
      const held = bed.status === 'RESERVED' ? await repo.findHeldForBed(ctx.user.branchId, id, tx) : null;
      if (held) await closeHeld(ctx, held, { status: 'RELEASED', releaseReason: 'Bed changed on the board' }, new Date(), tx);

      // Only from the status the user saw: if IPD took the bed meanwhile, nothing changes.
      const from = held ? 'FREE' : bed.status;
      const changed = await repo.conditionalUpdateBedStatus(ctx.user.branchId, id, from, input.status, tx, input.notes);
      if (changed === 0) {
        throw conflict('This bed changed while you were looking at it (it may have just been assigned). Reload the board and try again.');
      }
      const row = await repo.findBedById(ctx.user.branchId, id, tx);
      if (!row) throw notFound('Bed');
      await auditService.record(
        ctx,
        {
          action: 'update',
          entity: 'bed',
          entityId: bed.id,
          summary: `Updated bed ${bed.code} status from ${bed.status} to ${input.status}`,
          changes: { status: { from: bed.status, to: input.status } },
        },
        tx,
      );
      return row;
    });

    return {
      data: {
        id: updated.id,
        code: updated.code,
        bedType: updated.bedType,
        status: updated.status,
        notes: updated.notes,
        wardId: updated.room.wardId,
        wardName: updated.room.ward.name,
        wardGender: updated.room.ward.gender ?? null,
        roomId: updated.roomId,
        roomName: updated.room.name,
        isActive: updated.isActive,
        version: updated.version,
      },
    };
  },

  // ---- For IPD: assign, release, transfer, chargeableDays. Each runs in IPD's transaction. ----

  async assign(
    ctx: AuthedContext,
    input: {
      bedId: string;
      admissionId: string;
      patientId: string;
      assignedAt?: Date;
      notes?: string | null;
    },
    tx: Db = prisma,
  ) {
    const assignedAt = input.assignedAt ?? new Date();
    await assertWardSuits(ctx, input.bedId, input.patientId, tx);

    // Conditional atomic update: only a FREE, active bed of this branch becomes OCCUPIED.
    const updatedCount = await repo.conditionalUpdateBedStatus(ctx.user.branchId, input.bedId, 'FREE', 'OCCUPIED', tx);
    if (updatedCount === 0) {
      throw conflict('This bed is no longer free (another desk may have just taken it). Choose another bed.');
    }

    const assignment = await repo.createAssignment(
      {
        ...scope(ctx),
        ...stamp(ctx),
        bed: { connect: { id: input.bedId } },
        admissionId: input.admissionId,
        patientId: input.patientId,
        from: assignedAt,
        notes: input.notes ?? null,
      },
      tx,
    );

    await auditService.record(
      ctx,
      {
        action: 'update',
        entity: 'bed',
        entityId: input.bedId,
        patientId: input.patientId,
        summary: `Assigned bed to admission ${input.admissionId}`,
      },
      tx,
    );

    return assignment;
  },

  // Release sets the bed to CLEANING; staff mark it FREE once it is ready.
  async release(
    ctx: AuthedContext,
    input: {
      bedId: string;
      admissionId: string;
      patientId?: string;
      releasedAt?: Date;
    },
    tx: Db = prisma,
  ) {
    const releasedAt = input.releasedAt ?? new Date();

    const closed = await repo.closeActiveAssignment(input.bedId, input.admissionId, releasedAt, tx);
    if (closed === 0) throw conflict('This patient is no longer in that bed. Reload and try again.');
    await repo.conditionalUpdateBedStatus(ctx.user.branchId, input.bedId, 'OCCUPIED', 'CLEANING', tx);

    await auditService.record(
      ctx,
      {
        action: 'update',
        entity: 'bed',
        entityId: input.bedId,
        patientId: input.patientId,
        summary: `Released bed from admission ${input.admissionId} (set to cleaning)`,
      },
      tx,
    );
    // Housekeeping raises the discharge clean on its board, inside this transaction.
    await publish(
      ctx,
      { name: 'BedsBedReleased', bedId: input.bedId, admissionId: input.admissionId, patientId: input.patientId ?? null, branchId: ctx.user.branchId, hospitalId: ctx.user.hospitalId },
      tx,
    );
  },

  // Closes the current assignment and opens one on the new bed; refused as a whole if the new bed
  // is not free.
  async transfer(
    ctx: AuthedContext,
    input: {
      fromBedId: string;
      toBedId: string;
      admissionId: string;
      patientId: string;
      transferredAt?: Date;
      notes?: string | null;
    },
    clientTx?: Db,
  ) {
    const run = async (tx: Db) => {
      const now = input.transferredAt ?? new Date();
      await assertWardSuits(ctx, input.toBedId, input.patientId, tx);

      const claimed = await repo.conditionalUpdateBedStatus(ctx.user.branchId, input.toBedId, 'FREE', 'OCCUPIED', tx);
      if (claimed === 0) {
        throw conflict('The new bed is no longer free (another desk may have just taken it). Choose another bed.');
      }

      const closed = await repo.closeActiveAssignment(input.fromBedId, input.admissionId, now, tx);
      if (closed === 0) throw conflict('This patient is no longer in their old bed. Reload and try again.');
      await repo.conditionalUpdateBedStatus(ctx.user.branchId, input.fromBedId, 'OCCUPIED', 'CLEANING', tx);

      const newAssignment = await repo.createAssignment(
        {
          ...scope(ctx),
          ...stamp(ctx),
          bed: { connect: { id: input.toBedId } },
          admissionId: input.admissionId,
          patientId: input.patientId,
          from: now,
          notes: input.notes ?? null,
        },
        tx,
      );

      await auditService.record(
        ctx,
        {
          action: 'update',
          entity: 'bed',
          entityId: input.toBedId,
          patientId: input.patientId,
          summary: `Transferred patient from bed ${input.fromBedId} to ${input.toBedId}`,
        },
        tx,
      );
      await publish(
        ctx,
        { name: 'BedsBedReleased', bedId: input.fromBedId, admissionId: input.admissionId, patientId: input.patientId, branchId: ctx.user.branchId, hospitalId: ctx.user.hospitalId },
        tx,
      );

      return newAssignment;
    };

    if (clientTx) {
      return run(clientTx);
    }
    return prisma.$transaction(run);
  },

  // Room charges of an admission, from its bed assignments, up to `through` (now, or discharge).
  // Rule (guide 10.5, to confirm with the owner): one day for every midnight, in the hospital's
  // time zone, that the patient spends in a bed, charged for the bed held at that midnight at the
  // tariff in force on the day that ends then. A stay that crosses no midnight is one day.
  async chargeableDays(ctx: AuthedContext, admissionId: string, through: Date = new Date(), tx: Db = prisma) {
    const assignments = await repo.listAssignmentsForAdmission(admissionId, tx);
    if (assignments.length === 0) return { lines: [], totalDays: 0, totalMinor: 0 };
    const [{ timezone }, tariffs] = await Promise.all([
      settingsService.getHospitalSummary(ctx.user.hospitalId),
      repo.listTariffs(ctx.user.branchId, undefined, tx),
    ]);
    return countRoomCharges(assignments, tariffs, timezone, through);
  },

  // ---- Wards, Rooms, & Bed Master -------------------------------------------

  async listWards(ctx: AuthedContext) {
    await this.backfillTextFloors(scope(ctx), ctx.user.id);
    const wards = await repo.listWards(ctx.user.branchId);
    return { data: wards.map(toWard) };
  },

  async createWard(
    ctx: AuthedContext,
    input: { name: string; code: string; floorId?: string | null; floor?: string | null; description?: string | null; gender?: WardGender | null },
  ) {
    const existing = await repo.findWardByCode(ctx.user.branchId, input.code);
    if (existing) {
      throw conflict(`A ward with code "${input.code}" already exists.`);
    }
    if (input.floorId) await this.activeFloorOrThrow(ctx, input.floorId);

    const ward = await repo.createWard({
      ...scope(ctx),
      ...stamp(ctx),
      name: input.name,
      code: input.code,
      floorId: input.floorId ?? null,
      floor: input.floorId ? null : (input.floor ?? null),
      description: input.description ?? null,
      gender: input.gender ?? null,
    });

    await auditService.record(ctx, {
      action: 'create',
      entity: 'ward',
      entityId: ward.id,
      summary: `Created ward ${ward.name} (${ward.code})`,
    });

    return { data: toWard({ ...ward, rooms: [] }) };
  },

  async updateWard(
    ctx: AuthedContext,
    id: string,
    input: { name?: string; floorId?: string | null; floor?: string | null; description?: string | null; gender?: WardGender | null; isActive?: boolean },
  ) {
    const ward = await repo.findWardById(ctx.user.branchId, id);
    if (!ward) throw notFound('Ward');
    if (input.floorId) await this.activeFloorOrThrow(ctx, input.floorId);

    const updated = await repo.updateWard(id, {
      updatedBy: ctx.user.id,
      ...(input.name ? { name: input.name } : {}),
      // Moving the ward onto a floor record retires its old free-text floor.
      ...(input.floorId !== undefined ? { floorId: input.floorId, floor: null } : {}),
      ...(input.floor !== undefined && input.floorId === undefined ? { floor: input.floor } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.gender !== undefined ? { gender: input.gender } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    });

    await auditService.record(ctx, {
      action: 'update',
      entity: 'ward',
      entityId: ward.id,
      summary: `Updated ward ${ward.code}`,
    });

    return { data: toWard({ ...updated, rooms: ward.rooms }) };
  },

  // ---- Floors ---------------------------------------------------------------

  async activeFloorOrThrow(ctx: AuthedContext, floorId: string) {
    const floor = await repo.findFloorById(ctx.user.branchId, floorId);
    if (!floor) throw notFound('Floor');
    if (!floor.isActive) throw businessRule('FLOOR_INACTIVE', `${floor.name} is switched off. Switch it on, or choose another floor.`);
    return floor;
  },

  // Wards set up before floors were records carry a free-text floor ("2nd Floor"). Each distinct
  // text becomes a floor record (matched by name, ignoring case) and the ward moves onto it.
  // Runs before wards and floors are read, and from database/backfill-bed-floors.ts.
  async backfillTextFloors(where: { hospitalId: string; branchId: string }, userId: string | null) {
    const wards = await repo.listWardsWithTextFloor(where.branchId);
    if (wards.length === 0) return 0;
    return prisma.$transaction(async (tx) => {
      let order = await repo.maxFloorOrder(where.branchId, tx);
      const byName = new Map<string, string>();
      for (const w of wards) {
        const name = (w.floor ?? '').trim();
        if (!name) continue;
        const key = name.toLowerCase();
        let floorId = byName.get(key);
        if (!floorId) {
          const found = await repo.findFloorByName(where.branchId, name, tx);
          floorId = found?.id ?? (await repo.createFloor({ ...where, name, sortOrder: ++order, createdBy: userId, updatedBy: userId }, tx)).id;
          byName.set(key, floorId);
        }
        await repo.updateWard(w.id, { floorId, floor: null, updatedBy: userId }, tx);
      }
      return wards.length;
    });
  },

  async listFloors(ctx: AuthedContext) {
    await this.backfillTextFloors(scope(ctx), ctx.user.id);
    const floors = await repo.listFloors(ctx.user.branchId);
    return {
      data: floors.map((f) => ({ id: f.id, name: f.name, sortOrder: f.sortOrder, isActive: f.isActive, wardCount: f._count.wards, version: f.version })),
    };
  },

  async createFloor(ctx: AuthedContext, input: CreateFloorInput) {
    return prisma.$transaction(async (tx) => {
      if (await repo.findFloorByName(ctx.user.branchId, input.name, tx)) throw conflict(`A floor called "${input.name}" already exists.`);
      const sortOrder = input.sortOrder ?? (await repo.maxFloorOrder(ctx.user.branchId, tx)) + 1;
      const floor = await repo.createFloor({ ...scope(ctx), ...stamp(ctx), name: input.name, sortOrder }, tx);
      await auditService.record(ctx, { action: 'create', entity: 'bed_floor', entityId: floor.id, summary: `Added floor ${floor.name}` }, tx);
      return { data: { id: floor.id, name: floor.name, sortOrder: floor.sortOrder, isActive: floor.isActive, wardCount: 0, version: floor.version } };
    });
  },

  async updateFloor(ctx: AuthedContext, id: string, input: UpdateFloorInput) {
    const { version: expected, ...changes } = input;
    return prisma.$transaction(async (tx) => {
      const before = await repo.findFloorById(ctx.user.branchId, id, tx);
      if (!before) throw notFound('Floor');
      assertVersion('floor', before, expected);
      if (changes.name && changes.name.toLowerCase() !== before.name.toLowerCase()) {
        if (await repo.findFloorByName(ctx.user.branchId, changes.name, tx)) throw conflict(`A floor called "${changes.name}" already exists.`);
      }
      const data = {
        updatedBy: ctx.user.id,
        ...(changes.name ? { name: changes.name } : {}),
        ...(changes.sortOrder !== undefined ? { sortOrder: changes.sortOrder } : {}),
        ...(changes.isActive !== undefined ? { isActive: changes.isActive } : {}),
      };
      if ((await repo.updateFloor(id, expected, data, tx)) === 0) throw staleRecord('floor');
      await auditService.record(
        ctx,
        {
          action: 'update',
          entity: 'bed_floor',
          entityId: id,
          summary: `Updated floor ${before.name}`,
          changes: diffChanges(
            { name: before.name, sortOrder: before.sortOrder, isActive: before.isActive },
            { name: changes.name ?? before.name, sortOrder: changes.sortOrder ?? before.sortOrder, isActive: changes.isActive ?? before.isActive },
            ['name', 'sortOrder', 'isActive'],
          ),
        },
        tx,
      );
      const after = (await repo.findFloorById(ctx.user.branchId, id, tx))!;
      const wardCount = (await repo.listFloors(ctx.user.branchId, tx)).find((f) => f.id === id)?._count.wards ?? 0;
      return { data: { id: after.id, name: after.name, sortOrder: after.sortOrder, isActive: after.isActive, wardCount, version: after.version } };
    });
  },

  async createRoom(
    ctx: AuthedContext,
    input: { wardId: string; name: string; code: string; roomType?: string | null },
  ) {
    const ward = await repo.findWardById(ctx.user.branchId, input.wardId);
    if (!ward) throw notFound('Ward');

    const existing = await repo.findRoomByCode(input.wardId, input.code);
    if (existing) {
      throw conflict(`A room with code "${input.code}" already exists in ward "${ward.name}".`);
    }

    const room = await repo.createRoom({
      ...scope(ctx),
      ...stamp(ctx),
      ward: { connect: { id: input.wardId } },
      name: input.name,
      code: input.code,
      roomType: input.roomType ?? null,
    });

    await auditService.record(ctx, {
      action: 'create',
      entity: 'room',
      entityId: room.id,
      summary: `Created room ${room.name} in ward ${ward.name}`,
    });

    return {
      data: {
        id: room.id,
        wardId: room.wardId,
        name: room.name,
        code: room.code,
        roomType: room.roomType,
        isActive: room.isActive,
        bedCount: 0,
      },
    };
  },

  async updateRoom(ctx: AuthedContext, id: string, input: UpdateRoomInput) {
    const room = await repo.findRoomById(ctx.user.branchId, id);
    if (!room) throw notFound('Room');
    const updated = await repo.updateRoom(id, {
      updatedBy: ctx.user.id,
      ...(input.name ? { name: input.name } : {}),
      ...(input.roomType !== undefined ? { roomType: input.roomType } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    });
    await auditService.record(ctx, {
      action: 'update',
      entity: 'room',
      entityId: id,
      summary: `Updated room ${room.name} in ward ${room.ward.name}`,
      changes: diffChanges(
        { name: room.name, roomType: room.roomType, isActive: room.isActive },
        { name: updated.name, roomType: updated.roomType, isActive: updated.isActive },
        ['name', 'roomType', 'isActive'],
      ),
    });
    return {
      data: { id: updated.id, wardId: updated.wardId, name: updated.name, code: updated.code, roomType: updated.roomType, isActive: updated.isActive },
    };
  },

  // "Add 4 beds" to room 101: 101-A, 101-B, 101-C, 101-D (codes already used in the branch are skipped).
  async createBedsBulk(ctx: AuthedContext, input: CreateBedsBulkInput) {
    const room = await repo.findRoomById(ctx.user.branchId, input.roomId);
    if (!room) throw notFound('Room');
    if (!room.isActive) throw businessRule('ROOM_INACTIVE', `${room.name} is switched off. Switch it on before adding beds.`);
    return prisma.$transaction(async (tx) => {
      const taken = await repo.listBedCodesLike(ctx.user.branchId, `${input.prefix}-`, tx);
      const codes = nextBedCodes(input.prefix, input.count, taken);
      if (codes.length < input.count) {
        throw businessRule('BED_CODES_USED_UP', `Only ${codes.length} more bed codes are free with prefix ${input.prefix}. Use another prefix.`);
      }
      const beds = [];
      for (const code of codes) {
        const bed = await repo.createBed(
          { ...scope(ctx), ...stamp(ctx), room: { connect: { id: room.id } }, code, bedType: input.bedType },
          tx,
        );
        beds.push(bed);
      }
      await auditService.record(
        ctx,
        { action: 'create', entity: 'bed', entityId: room.id, summary: `Added ${codes.length} beds (${codes.join(', ')}) to room ${room.name}` },
        tx,
      );
      return {
        data: beds.map((b) => ({
          id: b.id,
          code: b.code,
          bedType: b.bedType,
          status: b.status,
          notes: b.notes,
          wardId: b.room.wardId,
          wardName: b.room.ward.name,
          wardGender: b.room.ward.gender ?? null,
          roomId: b.roomId,
          roomName: b.room.name,
          isActive: b.isActive,
          version: b.version,
        })),
      };
    });
  },

  async createBed(
    ctx: AuthedContext,
    input: { roomId: string; code: string; bedType: BedType; notes?: string | null },
  ) {
    const room = await repo.findRoomById(ctx.user.branchId, input.roomId);
    if (!room) throw notFound('Room');

    const existing = await repo.findBedByCode(ctx.user.branchId, input.code);
    if (existing) {
      throw conflict(`A bed with code "${input.code}" already exists.`);
    }

    const bed = await repo.createBed({
      ...scope(ctx),
      ...stamp(ctx),
      room: { connect: { id: input.roomId } },
      code: input.code,
      bedType: input.bedType,
      notes: input.notes ?? null,
    });

    await auditService.record(ctx, {
      action: 'create',
      entity: 'bed',
      entityId: bed.id,
      summary: `Created bed ${bed.code} (${bed.bedType}) in room ${room.name}`,
    });

    return {
      data: {
        id: bed.id,
        code: bed.code,
        bedType: bed.bedType,
        status: bed.status,
        notes: bed.notes,
        wardId: bed.room.wardId,
        wardName: bed.room.ward.name,
        wardGender: bed.room.ward.gender ?? null,
        roomId: bed.roomId,
        roomName: bed.room.name,
        isActive: bed.isActive,
        version: bed.version,
      },
    };
  },

  async updateBed(
    ctx: AuthedContext,
    id: string,
    input: { code?: string; bedType?: BedType; notes?: string | null; isActive?: boolean },
  ) {
    const bed = await repo.findBedById(ctx.user.branchId, id);
    if (!bed) throw notFound('Bed');
    if (input.isActive === false && bed.status === 'OCCUPIED') {
      throw businessRule('BED_OCCUPIED', 'A patient is in this bed. Transfer or discharge them before taking the bed out of use.');
    }

    if (input.code && input.code !== bed.code) {
      const existing = await repo.findBedByCode(ctx.user.branchId, input.code);
      if (existing) throw conflict(`A bed with code "${input.code}" already exists.`);
    }

    const updated = await repo.updateBed(id, {
      updatedBy: ctx.user.id,
      ...(input.code ? { code: input.code } : {}),
      ...(input.bedType ? { bedType: input.bedType } : {}),
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    });

    await auditService.record(ctx, {
      action: 'update',
      entity: 'bed',
      entityId: bed.id,
      summary: `Updated bed ${bed.code}`,
    });

    return {
      data: {
        id: updated.id,
        code: updated.code,
        bedType: updated.bedType,
        status: updated.status,
        notes: updated.notes,
        wardId: updated.room.wardId,
        wardName: updated.room.ward.name,
        wardGender: updated.room.ward.gender ?? null,
        roomId: updated.roomId,
        roomName: updated.room.name,
        isActive: updated.isActive,
        version: updated.version,
      },
    };
  },

  // ---- Tariffs --------------------------------------------------------------

  async listTariffs(ctx: AuthedContext, query: { bedType?: BedType }) {
    const tariffs = await repo.listTariffs(ctx.user.branchId, query.bedType);

    return {
      data: tariffs.map((t) => ({
        id: t.id,
        bedType: t.bedType,
        dailyRateMinor: t.dailyRateMinor,
        taxPercent: t.taxPercent,
        effectiveFrom: t.effectiveFrom.toISOString().slice(0, 10),
        effectiveTo: t.effectiveTo ? t.effectiveTo.toISOString().slice(0, 10) : null,
      })),
    };
  },

  async createTariff(
    ctx: AuthedContext,
    input: { bedType: BedType; dailyRateMinor: number; taxPercent: number; effectiveFrom: string },
  ) {
    const effectiveFromDate = new Date(`${input.effectiveFrom}T00:00:00Z`);

    // Close any previous open tariff for this bed type
    await repo.closePreviousTariffs(
      ctx.user.branchId,
      input.bedType,
      effectiveFromDate,
    );

    const tariff = await repo.createTariff({
      ...scope(ctx),
      ...stamp(ctx),
      bedType: input.bedType,
      dailyRateMinor: input.dailyRateMinor,
      taxPercent: input.taxPercent,
      effectiveFrom: effectiveFromDate,
    });

    await auditService.record(ctx, {
      action: 'create',
      entity: 'tariff',
      entityId: tariff.id,
      summary: `Created tariff for ${tariff.bedType} at ₹${tariff.dailyRateMinor / 100}/day`,
    });

    return {
      data: {
        id: tariff.id,
        bedType: tariff.bedType,
        dailyRateMinor: tariff.dailyRateMinor,
        taxPercent: tariff.taxPercent,
        effectiveFrom: tariff.effectiveFrom.toISOString().slice(0, 10),
        effectiveTo: tariff.effectiveTo ? tariff.effectiveTo.toISOString().slice(0, 10) : null,
      },
    };
  },

  // For IPD estimates: the room tariff in force today (hospital time zone), or null.
  async currentTariff(ctx: AuthedContext, bedType: BedType) {
    const { timezone } = await settingsService.getHospitalSummary(ctx.user.hospitalId);
    const today = new Date(`${todayIn(timezone)}T00:00:00Z`);
    const t = await repo.findTariffForBedTypeAndDate(ctx.user.branchId, bedType, today);
    return t ? { dailyRateMinor: t.dailyRateMinor, taxPercent: t.taxPercent, effectiveFrom: isoDay(t.effectiveFrom) } : null;
  },

  // ---- Reservations for planned admissions -----------------------------------

  // Held reservations past their expiry become EXPIRED and free their bed. Runs whenever the
  // reservations are read, and before a new reservation or an admission.
  async expireOverdue(ctx: AuthedContext, now: Date = new Date(), tx: Db = prisma) {
    const overdue = await repo.listOverdue(ctx.user.branchId, now, tx);
    let count = 0;
    for (const r of overdue) {
      if (await closeHeld(ctx, r, { status: 'EXPIRED' }, now, tx)) count += 1;
    }
    return count;
  },

  async listReservations(ctx: AuthedContext, query: ListReservationsQuery) {
    await this.expireOverdue(ctx);
    const { rows, total } = await repo.listReservations(ctx.user.branchId, query);
    const patients = await patientsService.briefs(ctx, rows.map((r) => r.patientId));
    if (query.patientId) {
      await auditService.record(ctx, {
        action: 'read',
        entity: 'bed_reservation',
        entityId: query.patientId,
        patientId: query.patientId,
        summary: 'Viewed bed reservations of a patient',
      });
    }
    return toPage(rows.map((r) => toReservation(r, patients.get(r.patientId))), total, query);
  },

  // Holds one bed (FREE -> RESERVED) or only a bed type. One held reservation per patient.
  async reserve(ctx: AuthedContext, input: CreateReservationInput) {
    const now = new Date();
    return prisma.$transaction(async (tx) => {
      await repo.lockReservationPatient(input.patientId, tx);
      await this.expireOverdue(ctx, now, tx);
      const patient = await patientsService.brief(ctx, input.patientId, tx);
      if (patient.deceasedAt) throw businessRule('PATIENT_DECEASED', `${patient.fullName} (${patient.mrn}) is recorded as deceased. A bed cannot be held.`);
      const existing = await repo.findHeldForPatient(ctx.user.branchId, input.patientId, tx);
      if (existing) {
        throw businessRule('ALREADY_RESERVED', `${patient.fullName} already has a bed held until ${isoDay(existing.expiresAt)}. Release it first.`);
      }
      const { timezone } = await settingsService.getHospitalSummary(ctx.user.hospitalId);
      if (input.plannedDate < todayIn(timezone, now)) throw businessRule('EXPIRY_IN_PAST', 'The planned date is in the past.');
      const expiresAt = input.expiresAt ?? dayRangeIn(timezone, input.plannedDate).end;
      if (expiresAt <= now) throw businessRule('EXPIRY_IN_PAST', 'The hold would already be over. Choose a later expiry.');

      let bedType = input.bedType;
      if (input.bedId) {
        const bed = await repo.findBedById(ctx.user.branchId, input.bedId, tx);
        if (!bed || !bed.isActive) throw notFound('Bed');
        if (bed.status === 'OCCUPIED') throw businessRule('BED_OCCUPIED', `Bed ${bed.code} has a patient in it. Choose a free bed.`);
        if (bed.status !== 'FREE') throw businessRule('BED_NOT_FREE', `Bed ${bed.code} is not free (${bed.status.toLowerCase()}). Choose a free bed.`);
        await assertWardSuits(ctx, bed.id, patient.id, tx);
        const taken = await repo.conditionalUpdateBedStatus(ctx.user.branchId, bed.id, 'FREE', 'RESERVED', tx);
        if (taken === 0) throw conflict('This bed was just taken by another desk. Choose another bed.');
        bedType = bed.bedType;
      }
      if (!bedType) throw businessRule('BED_TYPE_REQUIRED', 'Choose a bed or a bed type.');

      const created = await repo.createReservation(
        {
          ...scope(ctx),
          ...stamp(ctx),
          patientId: patient.id,
          bedId: input.bedId,
          bedType,
          plannedDate: new Date(`${input.plannedDate}T00:00:00Z`),
          expiresAt,
          reason: input.reason,
        },
        tx,
      );
      await auditService.record(
        ctx,
        {
          action: 'create',
          entity: 'bed_reservation',
          entityId: created.id,
          patientId: patient.id,
          summary: `Reserved ${created.bed ? `bed ${created.bed.code}` : `a ${bedType} bed`} for ${patient.fullName} (${patient.mrn}) on ${input.plannedDate}`,
        },
        tx,
      );
      return { data: toReservation(created, patient) };
    });
  },

  async releaseReservation(ctx: AuthedContext, id: string, input: ReleaseReservationInput) {
    return prisma.$transaction(async (tx) => {
      const before = await repo.findReservation(ctx.user.branchId, id, tx);
      if (!before) throw notFound('Reservation');
      if (before.status !== 'HELD') throw businessRule('RESERVATION_NOT_HELD', `This reservation is already ${before.status.toLowerCase()}.`);
      assertVersion('reservation', before, input.version);
      const done = await closeHeld(ctx, before, { status: 'RELEASED', releaseReason: input.reason }, new Date(), tx);
      if (!done) throw staleRecord('reservation');
      const after = await repo.findReservation(ctx.user.branchId, id, tx);
      if (!after) throw notFound('Reservation');
      const patient = (await patientsService.briefs(ctx, [before.patientId])).get(before.patientId);
      return { data: toReservation(after, patient) };
    });
  },

  // For IPD, inside the admission transaction and before the bed is assigned: the patient's held
  // reservation is used up (or expired, if its time is over) and its bed freed, so the admission
  // can take that bed or any other. Returns the id of the reservation used, or null.
  async useReservationOnAdmit(ctx: AuthedContext, input: { patientId: string; admissionId: string }, tx: Db) {
    const now = new Date();
    const held = await repo.findHeldForPatient(ctx.user.branchId, input.patientId, tx);
    if (!held) return null;
    if (held.expiresAt < now) {
      await closeHeld(ctx, held, { status: 'EXPIRED' }, now, tx);
      return null;
    }
    const used = await closeHeld(ctx, held, { status: 'USED', admissionId: input.admissionId }, now, tx);
    return used ? held.id : null;
  },
};
