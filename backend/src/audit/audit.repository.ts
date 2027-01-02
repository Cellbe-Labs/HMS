import { prisma, type Db, type Prisma } from '../database/client.ts';
import { orderByFor, skipTake } from '../common/pagination.ts';
import type { AuditExportQuery, AuditLogQuery } from './audit.schemas.ts';

function whereFor(hospitalId: string, query: AuditExportQuery): Prisma.AuditLogWhereInput {
  return {
    hospitalId,
    userId: query.userId,
    action: query.action,
    entity: query.entity,
    entityId: query.entityId,
    patientId: query.patientId,
    occurredAt: query.from || query.to ? { gte: query.from, lt: query.to } : undefined,
    ...(query.search
      ? {
          OR: [
            { summary: { contains: query.search, mode: 'insensitive' } },
            { userName: { contains: query.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
}

export const auditRepository = {
  async create(data: Prisma.AuditLogUncheckedCreateInput, db: Db = prisma) {
    return db.auditLog.create({ data });
  },

  async createMany(data: Prisma.AuditLogCreateManyInput[], db: Db = prisma) {
    await db.auditLog.createMany({ data });
  },

  async list(hospitalId: string, query: AuditLogQuery) {
    const where = whereFor(hospitalId, query);
    const [rows, total] = await prisma.$transaction([
      prisma.auditLog.findMany({
        where,
        orderBy: orderByFor<string, Prisma.AuditLogOrderByWithRelationInput>(query.sort, { occurredAt: (d) => ({ occurredAt: d }) }, [
          { occurredAt: 'desc' },
        ]),
        ...skipTake(query),
      }),
      prisma.auditLog.count({ where }),
    ]);
    return { rows, total };
  },

  // Newest first, one batch at a time after `cursor` (the last row of the previous batch), for the export.
  async exportBatch(hospitalId: string, query: AuditExportQuery, take: number, cursor?: string) {
    return prisma.auditLog.findMany({
      where: whereFor(hospitalId, query),
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      take,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
  },
};
