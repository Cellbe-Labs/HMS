import type { Prisma, BedType, BedStatus } from '../../database/generated/client.ts';
import { prisma, type Db } from '../../database/client.ts';
import { bumpVersion, versionWhere } from '../../common/optimistic-lock.ts';
import { orderByFor, skipTake, type Sort } from '../../common/pagination.ts';

type ReservationStatus = 'HELD' | 'USED' | 'RELEASED' | 'EXPIRED';
const reservationInclude = { bed: { include: { room: { include: { ward: { include: { floorRef: true } } } } } } } as const;

export const bedsRepository = {
  // ---- For reports (read-only) ----------------------------------------------

  // Active beds counted by ward and status.
  async countByWardAndStatus(branchId: string) {
    return prisma.$queryRaw<{ wardId: string; wardName: string; status: string; count: bigint }[]>`
      SELECT w.id AS "wardId", w.name AS "wardName", b.status::text AS status, COUNT(*)::bigint AS count
      FROM beds.beds_bed b
      JOIN beds.beds_room r ON r.id = b.room_id
      JOIN beds.beds_ward w ON w.id = r.ward_id
      WHERE b.branch_id = ${branchId}::uuid AND b.is_active
      GROUP BY w.id, w.name, b.status`;
  },

  // Every bed counted by floor, ward and board state (a bed switched off in setup is BLOCKED).
  // The floor key matches the board: the floor record, else the old text floor, else 'none'.
  async countForBoard(branchId: string) {
    return prisma.$queryRaw<{ floorKey: string; floorName: string; sortOrder: number | null; wardId: string; wardName: string; state: string; count: bigint }[]>`
      SELECT COALESCE(w.floor_id::text, CASE WHEN btrim(COALESCE(w.floor, '')) <> '' THEN 'text:' || btrim(w.floor) END, 'none') AS "floorKey",
             COALESCE(f.name, NULLIF(btrim(COALESCE(w.floor, '')), ''), 'No floor set') AS "floorName",
             f.sort_order AS "sortOrder",
             w.id AS "wardId", w.name AS "wardName",
             CASE WHEN b.is_active THEN b.status::text ELSE 'BLOCKED' END AS state,
             COUNT(*)::bigint AS count
      FROM beds.beds_bed b
      JOIN beds.beds_room r ON r.id = b.room_id
      JOIN beds.beds_ward w ON w.id = r.ward_id
      LEFT JOIN beds.beds_floor f ON f.id = w.floor_id
      WHERE b.branch_id = ${branchId}::uuid
      GROUP BY 1, 2, 3, 4, 5, 6`;
  },

  // ---- Wards & Rooms --------------------------------------------------------

  async listWards(branchId: string, db: Db = prisma) {
    return db.bedsWard.findMany({
      where: { branchId },
      orderBy: [{ name: "asc" }, { code: "asc" }],
      include: {
        floorRef: true,
        rooms: {
          orderBy: [{ name: 'asc' }, { code: 'asc' }],
          include: {
            _count: { select: { beds: { where: { isActive: true } } } },
          },
        },
      },
    });
  },

  async findWardById(branchId: string, id: string, db: Db = prisma) {
    return db.bedsWard.findFirst({
      where: { branchId, id },
      include: {
        floorRef: true,
        rooms: {
          include: {
            _count: { select: { beds: { where: { isActive: true } } } },
          },
        },
      },
    });
  },

  async findWardByCode(branchId: string, code: string, db: Db = prisma) {
    return db.bedsWard.findUnique({
      where: { branchId_code: { branchId, code } },
    });
  },

  async createWard(data: Prisma.BedsWardUncheckedCreateInput, db: Db = prisma) {
    return db.bedsWard.create({ data, include: { floorRef: true } });
  },

  async updateWard(id: string, data: Prisma.BedsWardUncheckedUpdateInput, db: Db = prisma) {
    return db.bedsWard.update({ where: { id }, data, include: { floorRef: true } });
  },

  // ---- Floors ---------------------------------------------------------------

  async listFloors(branchId: string, db: Db = prisma) {
    return db.bedsFloor.findMany({
      where: { branchId },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: { _count: { select: { wards: true } } },
    });
  },

  async findFloorById(branchId: string, id: string, db: Db = prisma) {
    return db.bedsFloor.findFirst({ where: { branchId, id } });
  },

  async findFloorByName(branchId: string, name: string, db: Db = prisma) {
    return db.bedsFloor.findFirst({ where: { branchId, name: { equals: name, mode: "insensitive" } } });
  },

  async maxFloorOrder(branchId: string, db: Db = prisma) {
    const r = await db.bedsFloor.aggregate({ where: { branchId }, _max: { sortOrder: true } });
    return r._max.sortOrder ?? -1;
  },

  async createFloor(data: Prisma.BedsFloorUncheckedCreateInput, db: Db = prisma) {
    return db.bedsFloor.create({ data });
  },

  // Saves only at the version the editor loaded. Returns rows changed (0 = someone saved first).
  async updateFloor(id: string, expectedVersion: number, data: Prisma.BedsFloorUncheckedUpdateInput, db: Db = prisma) {
    const r = await db.bedsFloor.updateMany({ where: { id, ...versionWhere(expectedVersion) }, data: { ...data, ...bumpVersion } });
    return r.count;
  },

  // Wards still on the old free-text floor, to be moved onto a floor record.
  async listWardsWithTextFloor(branchId: string, db: Db = prisma) {
    return db.bedsWard.findMany({ where: { branchId, floorId: null, floor: { not: null } }, select: { id: true, floor: true } });
  },

  async findRoomById(branchId: string, id: string, db: Db = prisma) {
    return db.bedsRoom.findFirst({
      where: { branchId, id },
      include: { ward: { include: { floorRef: true } } },
    });
  },

  async findRoomByCode(wardId: string, code: string, db: Db = prisma) {
    return db.bedsRoom.findUnique({
      where: { wardId_code: { wardId, code } },
    });
  },

  async createRoom(data: Prisma.BedsRoomCreateInput, db: Db = prisma) {
    return db.bedsRoom.create({ data });
  },

  async updateRoom(id: string, data: Prisma.BedsRoomUpdateInput, db: Db = prisma) {
    return db.bedsRoom.update({ where: { id }, data });
  },

  async listBedCodesLike(branchId: string, prefix: string, db: Db = prisma) {
    const rows = await db.bedsBed.findMany({ where: { branchId, code: { startsWith: prefix } }, select: { code: true } });
    return rows.map((r) => r.code);
  },

  // ---- Beds -----------------------------------------------------------------

  async listBeds(
    branchId: string,
    filter: { wardId?: string; floorId?: string; bedType?: BedType; status?: BedStatus; search?: string },
    db: Db = prisma,
  ) {
    const where: Prisma.BedsBedWhereInput = {
      branchId,
      ...(filter.wardId ? { room: { wardId: filter.wardId } } : {}),
      ...(filter.floorId ? { room: { ward: { floorId: filter.floorId } } } : {}),
      ...(filter.bedType ? { bedType: filter.bedType } : {}),
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.search
        ? {
            OR: [
              { code: { contains: filter.search, mode: 'insensitive' } },
              { room: { name: { contains: filter.search, mode: 'insensitive' } } },
              { room: { ward: { name: { contains: filter.search, mode: 'insensitive' } } } },
            ],
          }
        : {}),
    };

    return db.bedsBed.findMany({
      where,
      orderBy: [{ room: { ward: { name: 'asc' } } }, { room: { name: 'asc' } }, { code: 'asc' }],
      include: {
        room: {
          include: { ward: { include: { floorRef: true } } },
        },
        assignments: {
          where: { to: null },
          take: 1,
        },
      },
    });
  },

  async findBedById(branchId: string, id: string, db: Db = prisma) {
    return db.bedsBed.findFirst({
      where: { branchId, id },
      include: {
        room: {
          include: { ward: { include: { floorRef: true } } },
        },
        assignments: {
          where: { to: null },
          take: 1,
        },
      },
    });
  },

  async findBedsByIds(branchId: string, ids: string[], db: Db = prisma) {
    if (ids.length === 0) return [];
    return db.bedsBed.findMany({
      where: { branchId, id: { in: ids } },
      include: {
        room: {
          include: { ward: { include: { floorRef: true } } },
        },
      },
    });
  },

  async findBedByCode(branchId: string, code: string, db: Db = prisma) {
    return db.bedsBed.findUnique({
      where: { branchId_code: { branchId, code } },
    });
  },

  async createBed(data: Prisma.BedsBedCreateInput, db: Db = prisma) {
    return db.bedsBed.create({
      data,
      include: {
        room: { include: { ward: { include: { floorRef: true } } } },
      },
    });
  },

  async updateBed(id: string, data: Prisma.BedsBedUpdateInput, db: Db = prisma) {
    return db.bedsBed.update({
      where: { id },
      data,
      include: {
        room: { include: { ward: { include: { floorRef: true } } } },
      },
    });
  },

  // Conditional update for double-assignment safety: only an active bed of this branch that is
  // currently in `expectedStatus` gets `newStatus`. Under concurrency the row lock makes the second
  // desk re-check the status and change nothing. Returns rows changed (1 = done, 0 = someone else won).
  async conditionalUpdateBedStatus(
    branchId: string,
    id: string,
    expectedStatus: BedStatus,
    newStatus: BedStatus,
    db: Db = prisma,
    notes?: string | null,
  ) {
    const result = await db.bedsBed.updateMany({
      where: { id, branchId, status: expectedStatus, isActive: true },
      data: { status: newStatus, version: { increment: 1 }, ...(notes !== undefined ? { notes } : {}) },
    });
    return result.count;
  },

  // ---- Assignments ----------------------------------------------------------

  async createAssignment(data: Prisma.BedsAssignmentCreateInput, db: Db = prisma) {
    return db.bedsAssignment.create({ data });
  },

  async closeActiveAssignment(bedId: string, admissionId: string, toDate: Date, db: Db = prisma) {
    const result = await db.bedsAssignment.updateMany({
      where: { bedId, admissionId, to: null },
      data: { to: toDate, version: { increment: 1 } },
    });
    return result.count;
  },

  async findActiveAssignmentByAdmission(admissionId: string, db: Db = prisma) {
    return db.bedsAssignment.findFirst({
      where: { admissionId, to: null },
      include: {
        bed: {
          include: {
            room: { include: { ward: { include: { floorRef: true } } } },
          },
        },
      },
    });
  },

  async listAssignmentsForAdmission(admissionId: string, db: Db = prisma) {
    return db.bedsAssignment.findMany({
      where: { admissionId },
      orderBy: { from: 'asc' },
      include: {
        bed: {
          include: {
            room: { include: { ward: { include: { floorRef: true } } } },
          },
        },
      },
    });
  },

  // ---- Tariffs --------------------------------------------------------------

  async listTariffs(branchId: string, bedType?: BedType, db: Db = prisma) {
    return db.bedsTariff.findMany({
      where: {
        branchId,
        ...(bedType ? { bedType } : {}),
      },
      orderBy: [{ bedType: 'asc' }, { effectiveFrom: 'desc' }],
    });
  },

  async findTariffForBedTypeAndDate(branchId: string, bedType: BedType, date: Date, db: Db = prisma) {
    return db.bedsTariff.findFirst({
      where: {
        branchId,
        bedType,
        effectiveFrom: { lte: date },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: date } }],
      },
      orderBy: { effectiveFrom: 'desc' },
    });
  },

  async createTariff(data: Prisma.BedsTariffCreateInput, db: Db = prisma) {
    return db.bedsTariff.create({ data });
  },

  // ---- Reservations ---------------------------------------------------------

  // Serialises reservations for one patient, so two desks cannot both hold a bed for them.
  async lockReservationPatient(patientId: string, db: Db) {
    await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`beds-reservation:${patientId}`}))`;
  },

  async createReservation(data: Prisma.BedsReservationUncheckedCreateInput, db: Db = prisma) {
    return db.bedsReservation.create({ data, include: reservationInclude });
  },

  async findReservation(branchId: string, id: string, db: Db = prisma) {
    return db.bedsReservation.findFirst({ where: { branchId, id }, include: reservationInclude });
  },

  async findHeldForPatient(branchId: string, patientId: string, db: Db = prisma) {
    return db.bedsReservation.findFirst({ where: { branchId, patientId, status: 'HELD' }, include: reservationInclude });
  },

  // The held reservation that holds one bed, if any.
  async findHeldForBed(branchId: string, bedId: string, db: Db = prisma) {
    return db.bedsReservation.findFirst({ where: { branchId, bedId, status: 'HELD' }, include: reservationInclude });
  },

  // Held reservations whose time is up (oldest first), to be expired one by one.
  async listOverdue(branchId: string, now: Date, db: Db = prisma) {
    return db.bedsReservation.findMany({ where: { branchId, status: 'HELD', expiresAt: { lt: now } }, orderBy: { expiresAt: 'asc' }, take: 200 });
  },

  // Closes a held reservation only if it is still held at the expected version. Returns rows changed.
  async closeReservation(
    id: string,
    expectedVersion: number,
    data: { status: 'USED' | 'RELEASED' | 'EXPIRED'; closedAt: Date; updatedBy: string | null; admissionId?: string; releaseReason?: string | null },
    db: Db = prisma,
  ) {
    const result = await db.bedsReservation.updateMany({
      where: { id, status: 'HELD', ...versionWhere(expectedVersion) },
      data: { ...data, ...bumpVersion },
    });
    return result.count;
  },

  async listReservations(
    branchId: string,
    query: { page: number; pageSize: number; status?: ReservationStatus; patientId?: string; sort?: Sort<'plannedDate' | 'expiresAt' | 'createdAt'> },
  ) {
    const where: Prisma.BedsReservationWhereInput = { branchId, status: query.status, patientId: query.patientId };
    const orderBy = orderByFor<'plannedDate' | 'expiresAt' | 'createdAt', Prisma.BedsReservationOrderByWithRelationInput>(
      query.sort,
      { plannedDate: (d) => ({ plannedDate: d }), expiresAt: (d) => ({ expiresAt: d }), createdAt: (d) => ({ createdAt: d }) },
      [{ createdAt: 'desc' }, { id: 'desc' }],
    );
    const [rows, total] = await prisma.$transaction([
      prisma.bedsReservation.findMany({ where, orderBy, include: reservationInclude, ...skipTake(query) }),
      prisma.bedsReservation.count({ where }),
    ]);
    return { rows, total };
  },

  async closePreviousTariffs(
    branchId: string,
    bedType: BedType,
    beforeDate: Date,
    db: Db = prisma,
  ) {
    const dayBefore = new Date(beforeDate);
    dayBefore.setDate(dayBefore.getDate() - 1);

    return db.bedsTariff.updateMany({
      where: {
        branchId,
        bedType,
        effectiveTo: null,
        effectiveFrom: { lt: beforeDate },
      },
      data: {
        effectiveTo: dayBefore,
      },
    });
  },
};

