import { bumpVersion, versionWhere } from '../../common/optimistic-lock.ts';
import { orderByFor, skipTake } from '../../common/pagination.ts';
import { prisma, type Db, type Prisma } from '../../database/client.ts';
import type { PantryOrderStatus } from '../../database/generated/client.ts';
import type { ListDietTypesQuery, ListPantryItemsQuery, ListPantryOrdersQuery } from './diet.schemas.ts';

const orderInclude = { dietType: { select: { id: true, name: true } } } as const satisfies Prisma.DietOrderInclude;
export type OrderWithType = Prisma.DietOrderGetPayload<{ include: typeof orderInclude }>;

const pantryOrderInclude = { lines: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } } as const satisfies Prisma.PantryOrderInclude;
export type PantryOrderWithLines = Prisma.PantryOrderGetPayload<{ include: typeof pantryOrderInclude }>;

export const dietRepository = {
  // Serialises diet orders of one admission, so two wards cannot both leave an active order.
  async lockAdmission(admissionId: string, db: Db) {
    await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`diet:admission:${admissionId}`}))`;
  },

  // ---- Types -----------------------------------------------------------------------------------

  async listTypes(branchId: string, query: ListDietTypesQuery) {
    const where: Prisma.DietTypeWhereInput = { branchId };
    if (!query.includeInactive) where.isActive = true;
    if (query.search) where.name = { contains: query.search, mode: 'insensitive' };
    const [rows, total] = await prisma.$transaction([
      prisma.dietType.findMany({
        where,
        orderBy: orderByFor<string, Prisma.DietTypeOrderByWithRelationInput>(query.sort, { name: (d) => ({ name: d }), createdAt: (d) => ({ createdAt: d }) }, [{ name: 'asc' }, { id: 'asc' }]),
        ...skipTake(query),
      }),
      prisma.dietType.count({ where }),
    ]);
    return { rows, total };
  },

  async findType(branchId: string, id: string, db: Db = prisma) {
    return db.dietType.findFirst({ where: { branchId, id } });
  },

  async findTypeByName(branchId: string, name: string, db: Db = prisma) {
    return db.dietType.findFirst({ where: { branchId, name: { equals: name, mode: 'insensitive' } } });
  },

  async createType(data: Prisma.DietTypeUncheckedCreateInput, db: Db) {
    return db.dietType.create({ data });
  },

  async updateType(id: string, data: Prisma.DietTypeUncheckedUpdateInput, expectedVersion: number, db: Db) {
    return db.dietType.update({ where: { id, ...versionWhere(expectedVersion) }, data: { ...data, ...bumpVersion } });
  },

  // ---- Orders ----------------------------------------------------------------------------------

  async ordersForAdmission(branchId: string, admissionId: string, db: Db = prisma) {
    return db.dietOrder.findMany({ where: { branchId, admissionId }, include: orderInclude, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
  },

  async findOrder(branchId: string, id: string, db: Db = prisma) {
    return db.dietOrder.findFirst({ where: { branchId, id }, include: orderInclude });
  },

  async findActiveOrder(branchId: string, admissionId: string, db: Db = prisma) {
    return db.dietOrder.findFirst({ where: { branchId, admissionId, status: 'ACTIVE' }, include: orderInclude });
  },

  async createOrder(data: Prisma.DietOrderUncheckedCreateInput, db: Db) {
    return db.dietOrder.create({ data, include: orderInclude });
  },

  async endOrder(id: string, data: Prisma.DietOrderUncheckedUpdateInput, expectedVersion: number | undefined, db: Db) {
    return db.dietOrder.update({ where: { id, status: 'ACTIVE', ...versionWhere(expectedVersion) }, data: { ...data, ...bumpVersion }, include: orderInclude });
  },

  // Active orders whose span touches [start, end).
  async activeOrdersBetween(branchId: string, start: Date, end: Date) {
    return prisma.dietOrder.findMany({
      where: { branchId, status: 'ACTIVE', startAt: { lt: end }, OR: [{ endAt: null }, { endAt: { gt: start } }] },
      include: orderInclude,
      orderBy: [{ createdAt: 'asc' }],
    });
  },

  // ---- Servings --------------------------------------------------------------------------------

  async servingsOn(branchId: string, mealDate: Date) {
    return prisma.dietServing.findMany({ where: { branchId, mealDate } });
  },

  async findServing(admissionId: string, mealDate: Date, meal: Prisma.DietServingUncheckedCreateInput['meal'], db: Db = prisma) {
    return db.dietServing.findUnique({ where: { admissionId_mealDate_meal: { admissionId, mealDate, meal } } });
  },

  // Meals already served to this admission on a day (the first one of the day bills the diet).
  async countServingsOn(admissionId: string, mealDate: Date, db: Db = prisma) {
    return db.dietServing.count({ where: { admissionId, mealDate } });
  },

  async createServing(data: Prisma.DietServingUncheckedCreateInput, db: Db) {
    return db.dietServing.create({ data });
  },

  // ---- Merges ----------------------------------------------------------------------------------

  async repointPatient(fromId: string, toId: string, db: Db) {
    await db.dietOrder.updateMany({ where: { patientId: fromId }, data: { patientId: toId } });
    await db.dietServing.updateMany({ where: { patientId: fromId }, data: { patientId: toId } });
    await db.pantryOrder.updateMany({ where: { patientId: fromId }, data: { patientId: toId } });
  },

  // ---- Pantry menu -----------------------------------------------------------------------------

  async listPantryItems(branchId: string, query: ListPantryItemsQuery) {
    const where: Prisma.PantryItemWhereInput = { branchId };
    if (!query.includeUnavailable) where.isAvailable = true;
    if (query.category) where.category = query.category;
    if (query.search) where.OR = [{ name: { contains: query.search, mode: 'insensitive' } }, { code: { contains: query.search, mode: 'insensitive' } }];
    const [rows, total] = await prisma.$transaction([
      prisma.pantryItem.findMany({
        where,
        orderBy: orderByFor<string, Prisma.PantryItemOrderByWithRelationInput>(
          query.sort,
          { code: (d) => ({ code: d }), name: (d) => ({ name: d }), category: (d) => ({ category: d }), priceMinor: (d) => ({ priceMinor: d }) },
          [{ category: 'asc' }, { name: 'asc' }, { id: 'asc' }],
        ),
        ...skipTake(query),
      }),
      prisma.pantryItem.count({ where }),
    ]);
    return { rows, total };
  },

  async findPantryItem(branchId: string, id: string, db: Db = prisma) {
    return db.pantryItem.findFirst({ where: { branchId, id } });
  },

  async findPantryItemByCode(branchId: string, code: string, db: Db = prisma) {
    return db.pantryItem.findFirst({ where: { branchId, code: { equals: code, mode: 'insensitive' } } });
  },

  async findPantryItems(branchId: string, ids: string[], db: Db = prisma) {
    return db.pantryItem.findMany({ where: { branchId, id: { in: ids } } });
  },

  async createPantryItem(data: Prisma.PantryItemUncheckedCreateInput, db: Db) {
    return db.pantryItem.create({ data });
  },

  async updatePantryItem(id: string, data: Prisma.PantryItemUncheckedUpdateInput, expectedVersion: number, db: Db) {
    return db.pantryItem.update({ where: { id, ...versionWhere(expectedVersion) }, data: { ...data, ...bumpVersion } });
  },

  // ---- Pantry orders ---------------------------------------------------------------------------

  async listPantryOrders(branchId: string, query: ListPantryOrdersQuery) {
    const where: Prisma.PantryOrderWhereInput = { branchId };
    if (query.status === 'OPEN') where.status = { in: ['PLACED', 'PREPARING'] };
    else if (query.status) where.status = query.status;
    if (query.admissionId) where.admissionId = query.admissionId;
    if (query.search) {
      where.OR = [
        { orderNumber: { contains: query.search, mode: 'insensitive' } },
        { bedCode: { contains: query.search, mode: 'insensitive' } },
        { wardName: { contains: query.search, mode: 'insensitive' } },
      ];
    }
    const done = query.status === 'DELIVERED' || query.status === 'CANCELLED';
    const [rows, total] = await prisma.$transaction([
      prisma.pantryOrder.findMany({
        where,
        include: pantryOrderInclude,
        orderBy: orderByFor<string, Prisma.PantryOrderOrderByWithRelationInput>(
          query.sort,
          { createdAt: (d) => ({ createdAt: d }), bedCode: (d) => ({ bedCode: d }) },
          // The waiting queue is worked oldest first; finished orders show newest first.
          [{ createdAt: done ? 'desc' : 'asc' }, { id: 'asc' }],
        ),
        ...skipTake(query),
      }),
      prisma.pantryOrder.count({ where }),
    ]);
    return { rows, total };
  },

  async findPantryOrder(branchId: string, id: string, db: Db = prisma) {
    return db.pantryOrder.findFirst({ where: { branchId, id }, include: pantryOrderInclude });
  },

  async createPantryOrder(data: Prisma.PantryOrderUncheckedCreateInput, lines: Omit<Prisma.PantryOrderLineUncheckedCreateInput, 'orderId'>[], db: Db) {
    const order = await db.pantryOrder.create({ data });
    await db.pantryOrderLine.createMany({ data: lines.map((l) => ({ ...l, orderId: order.id })) });
    return db.pantryOrder.findUniqueOrThrow({ where: { id: order.id }, include: pantryOrderInclude });
  },

  // Moves an order on only from the statuses given and at the version the user saw, so two
  // deliveries at once cannot both win (and charge twice). Throws when nothing matched.
  async movePantryOrder(id: string, from: PantryOrderStatus[], data: Prisma.PantryOrderUncheckedUpdateInput, expectedVersion: number, db: Db) {
    return db.pantryOrder.update({ where: { id, status: { in: from }, ...versionWhere(expectedVersion) }, data: { ...data, ...bumpVersion }, include: pantryOrderInclude });
  },

  // Records where the delivered lines were charged (same transaction as the move).
  async setPantryCharge(id: string, data: { billId: string | null; chargeNote: string | null }, db: Db) {
    return db.pantryOrder.update({ where: { id }, data, include: pantryOrderInclude });
  },
};
