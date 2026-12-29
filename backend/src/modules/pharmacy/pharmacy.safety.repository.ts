import { prisma, type Db, type Prisma } from '../../database/client.ts';
import { skipTake } from '../../common/pagination.ts';
import type { ListExternalQuery, ListInteractionsQuery, ListPendingQuery } from './pharmacy.safety.schemas.ts';

export const safetyRepository = {
  // ---- Interactions ----------------------------------------------------------

  async listInteractions(branchId: string, q: ListInteractionsQuery, db: Db = prisma) {
    const where: Prisma.PharmacyInteractionWhereInput = {
      branchId,
      severity: q.severity,
      isActive: q.isActive,
      ...(q.search ? { OR: [{ genericA: { contains: q.search, mode: 'insensitive' } }, { genericB: { contains: q.search, mode: 'insensitive' } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      db.pharmacyInteraction.findMany({ where, orderBy: [{ genericA: 'asc' }, { genericB: 'asc' }], ...skipTake(q) }),
      db.pharmacyInteraction.count({ where }),
    ]);
    return { rows, total };
  },

  activeInteractions(branchId: string, generics: string[], db: Db = prisma) {
    return db.pharmacyInteraction.findMany({
      where: { branchId, isActive: true, OR: [{ genericA: { in: generics } }, { genericB: { in: generics } }] },
    });
  },

  findInteraction(branchId: string, id: string, db: Db = prisma) {
    return db.pharmacyInteraction.findFirst({ where: { branchId, id } });
  },

  findInteractionByPair(branchId: string, genericA: string, genericB: string, db: Db = prisma) {
    return db.pharmacyInteraction.findFirst({ where: { branchId, genericA, genericB } });
  },

  createInteraction(data: Prisma.PharmacyInteractionUncheckedCreateInput, db: Db = prisma) {
    return db.pharmacyInteraction.create({ data });
  },

  updateInteraction(id: string, data: Prisma.PharmacyInteractionUncheckedUpdateInput, expectedVersion: number, db: Db = prisma) {
    return db.pharmacyInteraction.update({ where: { id, version: expectedVersion }, data: { ...data, version: { increment: 1 } } });
  },

  // ---- Dose and age limits -----------------------------------------------------

  findSafety(medicineId: string, db: Db = prisma) {
    return db.pharmacyMedicineSafety.findUnique({ where: { medicineId } });
  },

  safetyOf(medicineIds: string[], db: Db = prisma) {
    return db.pharmacyMedicineSafety.findMany({ where: { medicineId: { in: medicineIds } } });
  },

  createSafety(data: Prisma.PharmacyMedicineSafetyUncheckedCreateInput, db: Db = prisma) {
    return db.pharmacyMedicineSafety.create({ data });
  },

  updateSafety(medicineId: string, data: Prisma.PharmacyMedicineSafetyUncheckedUpdateInput, expectedVersion: number, db: Db = prisma) {
    return db.pharmacyMedicineSafety.update({ where: { medicineId, version: expectedVersion }, data: { ...data, version: { increment: 1 } } });
  },

  medicinesByIds(branchId: string, ids: string[], db: Db = prisma) {
    return db.pharmacyMedicine.findMany({ where: { branchId, id: { in: ids } }, select: { id: true, name: true, genericName: true } });
  },

  // Medicines sold to the patient since a date (completed sales only).
  async recentSoldMedicineIds(branchId: string, patientId: string, since: Date, db: Db = prisma) {
    const rows = await db.pharmacySaleLine.findMany({
      where: { sale: { branchId, patientId, status: 'COMPLETED', createdAt: { gte: since } } },
      select: { medicineId: true },
      distinct: ['medicineId'],
      take: 100,
    });
    return rows.map((r) => r.medicineId);
  },

  // ---- Counselling -------------------------------------------------------------

  createCounselling(rows: Prisma.PharmacyCounsellingUncheckedCreateInput[], db: Db = prisma) {
    return db.pharmacyCounselling.createMany({ data: rows });
  },

  countsellingOfSale(saleId: string, db: Db = prisma) {
    return db.pharmacyCounselling.findMany({ where: { saleId }, orderBy: { createdAt: 'asc' } });
  },

  // ---- Outside prescriptions -----------------------------------------------------

  async listExternal(branchId: string, q: ListExternalQuery, db: Db = prisma) {
    const where: Prisma.PharmacyExternalPrescriptionWhereInput = {
      branchId,
      patientId: q.patientId,
      ...(q.search
        ? {
            OR: [
              { patientName: { contains: q.search, mode: 'insensitive' } },
              { doctorName: { contains: q.search, mode: 'insensitive' } },
              { clinic: { contains: q.search, mode: 'insensitive' } },
              { doctorRegistrationNumber: { contains: q.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      db.pharmacyExternalPrescription.findMany({
        where,
        orderBy: [{ prescribedOn: 'desc' }, { id: 'desc' }],
        include: { _count: { select: { sales: true } } },
        ...skipTake(q),
      }),
      db.pharmacyExternalPrescription.count({ where }),
    ]);
    return { rows, total };
  },

  findExternal(branchId: string, id: string, db: Db = prisma) {
    return db.pharmacyExternalPrescription.findFirst({
      where: { branchId, id },
      include: { sales: { orderBy: { createdAt: 'asc' } } },
    });
  },

  createExternal(data: Prisma.PharmacyExternalPrescriptionUncheckedCreateInput, db: Db = prisma) {
    return db.pharmacyExternalPrescription.create({ data });
  },

  // Only ever sets the document, once: the row is otherwise never changed.
  async attachExternalDocument(id: string, data: { documentKey: string; documentName: string; documentMimeType: string; documentSize: number; updatedBy: string }, db: Db = prisma) {
    const done = await db.pharmacyExternalPrescription.updateMany({ where: { id, documentKey: null }, data });
    return done.count === 1;
  },

  linkExternalSale(data: Prisma.PharmacyExternalPrescriptionSaleUncheckedCreateInput, db: Db = prisma) {
    return db.pharmacyExternalPrescriptionSale.create({ data });
  },

  // ---- Pending balances --------------------------------------------------------

  async listPending(branchId: string, q: ListPendingQuery, patientIds: string[] | null, db: Db = prisma) {
    const where: Prisma.PharmacyPendingItemWhereInput = {
      branchId,
      status: 'OPEN',
      ...(q.search ? { OR: [{ medicineName: { contains: q.search, mode: 'insensitive' } }, ...(patientIds?.length ? [{ patientId: { in: patientIds } }] : [])] } : {}),
    };
    const [rows, total] = await Promise.all([
      db.pharmacyPendingItem.findMany({ where, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], ...skipTake(q) }),
      db.pharmacyPendingItem.count({ where }),
    ]);
    return { rows, total };
  },

  findPending(branchId: string, id: string, db: Db = prisma) {
    return db.pharmacyPendingItem.findFirst({ where: { branchId, id } });
  },

  pendingForVisit(branchId: string, visitId: string, db: Db = prisma) {
    return db.pharmacyPendingItem.findMany({ where: { branchId, visitId } });
  },

  findPendingByPrescriptionItem(prescriptionItemId: string, db: Db = prisma) {
    return db.pharmacyPendingItem.findUnique({ where: { prescriptionItemId } });
  },

  createPending(data: Prisma.PharmacyPendingItemUncheckedCreateInput, db: Db = prisma) {
    return db.pharmacyPendingItem.create({ data });
  },

  updatePending(id: string, data: Prisma.PharmacyPendingItemUncheckedUpdateInput, expectedVersion: number | undefined, db: Db = prisma) {
    return db.pharmacyPendingItem.update({
      where: { id, ...(expectedVersion === undefined ? {} : { version: expectedVersion }) },
      data: { ...data, version: { increment: 1 } },
    });
  },

  countOpenPending(branchId: string, db: Db = prisma) {
    return db.pharmacyPendingItem.count({ where: { branchId, status: 'OPEN' } });
  },

  // ---- Prescription arrivals (worklist badge) -------------------------------------

  createArrival(data: Prisma.PharmacyRxArrivalUncheckedCreateInput, db: Db = prisma) {
    return db.pharmacyRxArrival.upsert({ where: { visitId: data.visitId }, create: data, update: {} });
  },

  markArrivalDispensed(visitId: string, db: Db = prisma) {
    return db.pharmacyRxArrival.updateMany({ where: { visitId, dispensedAt: null }, data: { dispensedAt: new Date() } });
  },

  countWaitingArrivals(branchId: string, db: Db = prisma) {
    return db.pharmacyRxArrival.count({ where: { branchId, dispensedAt: null } });
  },
};
