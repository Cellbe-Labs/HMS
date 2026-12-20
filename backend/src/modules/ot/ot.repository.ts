import { skipTake } from '../../common/pagination.ts';
import { bumpVersion, versionWhere } from '../../common/optimistic-lock.ts';
import { prisma, type Db } from '../../database/client.ts';
import type { Prisma } from '../../database/generated/client.ts';
import type { ListSurgeriesQuery } from './ot.schemas.ts';

const withAddenda = {
  addenda: { orderBy: { createdAt: 'asc' } },
  items: { where: { deletedAt: null }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
  sets: { where: { deletedAt: null }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
} satisfies Prisma.OtSurgeryInclude;
export type SurgeryRow = Prisma.OtSurgeryGetPayload<{ include: typeof withAddenda }>;

export const otRepository = {
  // ---- Theatres
  async listTheatres(branchId: string, includeInactive: boolean) {
    return prisma.otTheatre.findMany({ where: { branchId, ...(includeInactive ? {} : { isActive: true }) }, orderBy: { code: 'asc' } });
  },
  async findTheatre(branchId: string, id: string, db: Db = prisma) {
    return db.otTheatre.findFirst({ where: { branchId, id } });
  },
  async findTheatreByCode(branchId: string, code: string, db: Db = prisma) {
    return db.otTheatre.findFirst({ where: { branchId, code } });
  },
  async createTheatre(data: Prisma.OtTheatreUncheckedCreateInput, db: Db) {
    return db.otTheatre.create({ data });
  },
  async updateTheatre(id: string, data: Prisma.OtTheatreUncheckedUpdateInput, expectedVersion: number, db: Db) {
    return db.otTheatre.update({ where: { id, ...versionWhere(expectedVersion) }, data: { ...data, ...bumpVersion } });
  },

  // ---- Surgeries
  // Serialises bookings of one theatre, so two coordinators cannot book the same slot.
  async lockTheatre(theatreId: string, db: Db) {
    await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`ot:${theatreId}`}))`;
  },

  // Live bookings of a theatre that overlap [start, end), other than `exceptId`.
  async overlapping(branchId: string, theatreId: string, start: Date, end: Date, exceptId: string | null, db: Db) {
    const rows = await db.otSurgery.findMany({
      where: {
        branchId,
        theatreId,
        status: { in: ['SCHEDULED', 'IN_PROGRESS'] },
        plannedStart: { lt: end },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { id: true, surgeryNumber: true, plannedStart: true, plannedMinutes: true },
    });
    return rows.filter((r) => r.plannedStart.getTime() + r.plannedMinutes * 60_000 > start.getTime());
  },

  async createSurgery(data: Prisma.OtSurgeryUncheckedCreateInput, db: Db) {
    return db.otSurgery.create({ data, include: withAddenda });
  },
  async findSurgery(branchId: string, id: string, db: Db = prisma) {
    return db.otSurgery.findFirst({ where: { branchId, id }, include: withAddenda });
  },
  async updateSurgery(id: string, data: Prisma.OtSurgeryUncheckedUpdateInput, expectedVersion: number, db: Db) {
    return db.otSurgery.update({ where: { id, ...versionWhere(expectedVersion) }, data: { ...data, ...bumpVersion }, include: withAddenda });
  },
  async addAddendum(data: Prisma.OtAddendumUncheckedCreateInput, db: Db) {
    return db.otAddendum.create({ data });
  },

  // ---- Consumables and implants
  async addItem(data: Prisma.OtSurgeryItemUncheckedCreateInput, db: Db) {
    return db.otSurgeryItem.create({ data });
  },
  async findItem(surgeryId: string, id: string, db: Db) {
    return db.otSurgeryItem.findFirst({ where: { id, surgeryId, deletedAt: null } });
  },
  async removeItem(id: string, updatedBy: string, db: Db) {
    return db.otSurgeryItem.update({ where: { id }, data: { deletedAt: new Date(), updatedBy } });
  },
  async markItems(ids: string[], data: Prisma.OtSurgeryItemUncheckedUpdateManyInput, db: Db) {
    if (ids.length > 0) await db.otSurgeryItem.updateMany({ where: { id: { in: ids } }, data });
  },

  // ---- CSSD sets used
  async addSet(data: Prisma.OtSurgerySetUncheckedCreateInput, db: Db) {
    return db.otSurgerySet.create({ data });
  },
  async findSet(surgeryId: string, id: string, db: Db) {
    return db.otSurgerySet.findFirst({ where: { id, surgeryId, deletedAt: null } });
  },
  // The surgery that already recorded this issue of the set, if any (one issue, one surgery).
  async setIssueUsedIn(setId: string, issuedAt: Date | null, db: Db) {
    return db.otSurgerySet.findFirst({ where: { setId, issuedAt, deletedAt: null }, select: { surgeryId: true } });
  },
  async removeSet(id: string, updatedBy: string, db: Db) {
    return db.otSurgerySet.update({ where: { id }, data: { deletedAt: new Date(), updatedBy } });
  },

  // A day's bookings across theatres, cancelled ones included (shown struck out).
  async listBetween(branchId: string, start: Date, end: Date) {
    return prisma.otSurgery.findMany({
      where: { branchId, plannedStart: { gte: start, lt: end } },
      orderBy: [{ plannedStart: 'asc' }, { id: 'asc' }],
      include: withAddenda,
    });
  },

  async list(branchId: string, query: ListSurgeriesQuery, patientIds: string[] | null) {
    const where: Prisma.OtSurgeryWhereInput = { branchId, status: query.status, patientId: query.patientId };
    if (query.search) {
      where.OR = [
        { surgeryNumber: { contains: query.search, mode: 'insensitive' } },
        { procedureName: { contains: query.search, mode: 'insensitive' } },
        ...(patientIds && patientIds.length > 0 ? [{ patientId: { in: patientIds } }] : []),
      ];
    }
    const [rows, total] = await prisma.$transaction([
      prisma.otSurgery.findMany({ where, orderBy: [{ plannedStart: 'desc' }, { id: 'desc' }], include: withAddenda, ...skipTake(query) }),
      prisma.otSurgery.count({ where }),
    ]);
    return { rows, total };
  },

  async repointPatient(fromId: string, toId: string, db: Db) {
    await db.otSurgery.updateMany({ where: { patientId: fromId }, data: { patientId: toId } });
  },
};
