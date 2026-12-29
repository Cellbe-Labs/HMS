import { orderByFor, skipTake } from '../../common/pagination.ts';
import { bumpVersion, versionWhere } from '../../common/optimistic-lock.ts';
import { prisma, type Db, type Prisma } from '../../database/client.ts';
import type { ListAppointmentsQuery } from './appointments.schemas.ts';

// Still coming or being seen: one of these per patient, doctor and day.
export const OPEN_STATUSES = ['BOOKED', 'CHECKED_IN', 'IN_CONSULTATION'] as const;
const toDate = (value: string) => new Date(`${value}T00:00:00Z`);

export const appointmentsRepository = {
  // Serialises bookings for one doctor's day until the transaction ends, so two desks cannot
  // take the same slot or token.
  async lockDoctorDay(doctorId: string, date: string, db: Db) {
    await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`appointments:${doctorId}:${date}`}))`;
  },

  // Slot starts already taken that day. A cancelled appointment frees its slot; anything else
  // (even a completed visit or a no-show) keeps it.
  async takenStarts(doctorId: string, date: string, excludeId: string | null, db: Db = prisma) {
    const rows = await db.appointment.findMany({
      where: { doctorId, date: toDate(date), kind: 'SCHEDULED', status: { not: 'CANCELLED' }, id: excludeId ? { not: excludeId } : undefined },
      select: { startAt: true },
    });
    return new Set(rows.map((r) => r.startAt!.getTime()));
  },

  async findOpenFor(patientId: string, doctorId: string, date: string, excludeId: string | null, db: Db) {
    return db.appointment.findFirst({
      where: { patientId, doctorId, date: toDate(date), status: { in: [...OPEN_STATUSES] }, id: excludeId ? { not: excludeId } : undefined },
    });
  },

  // A caller (no patient record yet) already holding an open booking with this doctor that day.
  async findOpenForGuest(guestPhone: string, doctorId: string, date: string, db: Db) {
    return db.appointment.findFirst({ where: { guestPhone, patientId: null, doctorId, date: toDate(date), status: { in: [...OPEN_STATUSES] } } });
  },

  async nextToken(doctorId: string, date: string, db: Db) {
    const result = await db.appointment.aggregate({ where: { doctorId, date: toDate(date) }, _max: { tokenNumber: true } });
    return (result._max.tokenNumber ?? 0) + 1;
  },

  async create(data: Prisma.AppointmentUncheckedCreateInput, db: Db) {
    return db.appointment.create({ data });
  },

  async find(branchId: string, id: string, db: Db = prisma) {
    return db.appointment.findFirst({ where: { id, branchId } });
  },

  async update(id: string, data: Prisma.AppointmentUncheckedUpdateInput, db: Db, expectedVersion?: number) {
    return db.appointment.update({ where: { id, ...versionWhere(expectedVersion) }, data: { ...data, ...bumpVersion } });
  },

  async list(branchId: string, query: ListAppointmentsQuery) {
    const where: Prisma.AppointmentWhereInput = {
      branchId,
      doctorId: query.doctorId,
      patientId: query.patientId,
      status: query.status,
      OR: query.phoned ? [{ patientId: null }, { channel: 'PHONE' }] : undefined,
      date: query.date ? toDate(query.date) : query.from || query.to ? { gte: query.from ? toDate(query.from) : undefined, lte: query.to ? toDate(query.to) : undefined } : undefined,
    };
    // A day's queue reads in token order; a patient's history newest first.
    const usual: Prisma.AppointmentOrderByWithRelationInput[] = query.patientId
      ? [{ date: 'desc' }, { tokenNumber: 'desc' }]
      : [{ date: 'asc' }, { tokenNumber: 'asc' }];
    const [rows, total] = await prisma.$transaction([
      prisma.appointment.findMany({
        where,
        orderBy: orderByFor<string, Prisma.AppointmentOrderByWithRelationInput>(
          query.sort,
          { startAt: (d) => ({ startAt: { sort: d, nulls: 'last' } }), tokenNumber: (d) => ({ tokenNumber: d }) },
          usual,
        ),
        ...skipTake(query),
      }),
      prisma.appointment.count({ where }),
    ]);
    return { rows, total };
  },

  // Rows per status for one day (optionally one doctor): the counts, not the rows.
  async countsByStatus(branchId: string, date: string, doctorId?: string) {
    return prisma.appointment.groupBy({ by: ['status'], where: { branchId, date: toDate(date), doctorId }, _count: { _all: true } });
  },

  async recentFor(branchId: string, patientId: string, fromDate: string, take = 30) {
    return prisma.appointment.findMany({
      where: { branchId, patientId, date: { gte: toDate(fromDate) } },
      orderBy: [{ date: 'desc' }, { tokenNumber: 'desc' }],
      take,
    });
  },

  // The waiting line's order: queue rank first, token number to break a tie.
  async firstWithStatus(branchId: string, doctorId: string, date: string, status: 'CHECKED_IN' | 'IN_CONSULTATION', db: Db) {
    return db.appointment.findFirst({ where: { branchId, doctorId, date: toDate(date), status }, orderBy: [{ queueRank: { sort: 'asc', nulls: 'last' } }, { tokenNumber: 'asc' }] });
  },

  // One doctor's waiting patients (checked in), in line order.
  async waitingLine(branchId: string, doctorId: string, date: string, db: Db) {
    return db.appointment.findMany({
      where: { branchId, doctorId, date: toDate(date), status: 'CHECKED_IN' },
      orderBy: [{ queueRank: { sort: 'asc', nulls: 'last' } }, { tokenNumber: 'asc' }],
    });
  },

  // The last rank in use that day, so a new arrival goes to the end of its group.
  async maxRank(doctorId: string, date: string, db: Db) {
    const r = await db.appointment.aggregate({ where: { doctorId, date: toDate(date), status: 'CHECKED_IN' }, _max: { queueRank: true } });
    return r._max.queueRank ?? 0;
  },

  // Writes ranks 1..n for the given appointment ids, in the order given.
  async setRanks(ids: string[], db: Db) {
    for (const [i, id] of ids.entries()) await db.appointment.update({ where: { id }, data: { queueRank: i + 1 } });
  },

  // Today's waiting and in-consultation patients for the queue screen.
  async queueFor(branchId: string, date: string, doctorIds: string[]) {
    if (doctorIds.length === 0) return [];
    return prisma.appointment.findMany({
      where: { branchId, date: toDate(date), doctorId: { in: doctorIds }, status: { in: ['CHECKED_IN', 'IN_CONSULTATION'] } },
      orderBy: [{ queueRank: { sort: 'asc', nulls: 'last' } }, { tokenNumber: 'asc' }],
      select: { id: true, doctorId: true, patientId: true, guestName: true, tokenNumber: true, status: true, room: true, startedAt: true },
    });
  },

  async repointPatient(fromId: string, toId: string, db: Db) {
    await db.appointment.updateMany({ where: { patientId: fromId }, data: { patientId: toId } });
  },

  // ---- OPD sessions (decision 0025) ----

  async findSession(branchId: string, doctorId: string, date: string, db: Db = prisma) {
    return db.opdSession.findUnique({ where: { branchId_doctorId_date: { branchId, doctorId, date: toDate(date) } } });
  },

  async sessionsOn(branchId: string, date: string, doctorIds: string[], db: Db = prisma) {
    if (doctorIds.length === 0) return [];
    return db.opdSession.findMany({ where: { branchId, date: toDate(date), doctorId: { in: doctorIds } } });
  },

  async createSession(data: Prisma.OpdSessionUncheckedCreateInput, db: Db) {
    return db.opdSession.create({ data });
  },

  async updateSession(id: string, data: Prisma.OpdSessionUncheckedUpdateInput, db: Db, expectedVersion: number) {
    return db.opdSession.update({ where: { id, ...versionWhere(expectedVersion) }, data: { ...data, ...bumpVersion } });
  },

  // Patients still expected or being seen by a doctor that day, in token order.
  async openFor(branchId: string, doctorId: string, date: string, db: Db) {
    return db.appointment.findMany({
      where: { branchId, doctorId, date: toDate(date), status: { in: [...OPEN_STATUSES] } },
      orderBy: { tokenNumber: 'asc' },
      select: { id: true, patientId: true, guestName: true, tokenNumber: true, status: true },
    });
  },

  async walkInCount(doctorId: string, date: string, db: Db) {
    return db.appointment.count({ where: { doctorId, date: toDate(date), kind: 'WALK_IN', status: { notIn: ['CANCELLED'] } } });
  },

  // Per doctor that day: scheduled visits still holding a slot, and walk-ins.
  async countsByDoctor(branchId: string, date: string, doctorIds: string[]) {
    if (doctorIds.length === 0) return [];
    return prisma.appointment.groupBy({
      by: ['doctorId', 'kind'],
      where: { branchId, date: toDate(date), doctorId: { in: doctorIds }, status: { notIn: ['CANCELLED', 'NO_SHOW'] } },
      _count: { _all: true },
    });
  },
};
