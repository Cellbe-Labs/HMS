import { orderByFor, skipTake } from '../../common/pagination.ts';
import { bumpVersion, versionWhere } from '../../common/optimistic-lock.ts';
import { prisma, Prisma, type Db } from '../../database/client.ts';
import type { ListBillsQuery, ListPaymentsQuery, PatientServicesQuery } from './billing.schemas.ts';

// Lines replaced on a draft are kept, marked deleted; everything else sees only the live ones.
const liveItems = { deletedAt: null } as const;
const itemCount = { _count: { select: { items: { where: liveItems } } } } as const;
const billWithItems = { items: { where: liveItems, orderBy: { position: 'asc' } }, ...itemCount } as const;
const paymentInclude = { bill: { select: { id: true, billNumber: true } } } as const;

import type { DateRange } from '../../common/date-range.ts';
export type { DateRange };
const between = ({ start, end }: DateRange) => (start || end ? { gte: start, lt: end } : undefined);

export const billingRepository = {
  // ---- Bills ----

  async listBills(branchId: string, query: ListBillsQuery, created: DateRange, matchingPatientIds?: string[]) {
    const where: Prisma.BillingBillWhereInput = {
      branchId,
      patientId: query.patientId,
      status: query.unpaid ? 'FINAL' : query.status,
      createdAt: between(created),
      ...(query.unpaid ? { paidMinor: { lt: prisma.billingBill.fields.totalMinor } } : {}),
      ...(query.payerKind ? { payerKind: query.payerKind } : {}),
      ...(query.search
        ? {
            OR: [
              { billNumber: { contains: query.search, mode: 'insensitive' } },
              // Patients whose name or MRN matches the search.
              ...(matchingPatientIds && matchingPatientIds.length > 0 ? [{ patientId: { in: matchingPatientIds } }] : []),
            ],
          }
        : {}),
    };
    const [rows, total] = await prisma.$transaction([
      prisma.billingBill.findMany({
        where,
        include: itemCount,
        orderBy: orderByFor<string, Prisma.BillingBillOrderByWithRelationInput>(
          query.sort,
          {
            createdAt: (d) => ({ createdAt: d }),
            billNumber: (d) => ({ billNumber: { sort: d, nulls: 'last' } }),
            totalMinor: (d) => ({ totalMinor: d }),
          },
          [{ createdAt: 'desc' }, { id: 'desc' }],
        ),
        ...skipTake(query),
      }),
      prisma.billingBill.count({ where }),
    ]);
    return { rows, total };
  },

  async findBill(branchId: string, id: string, db: Db = prisma) {
    return db.billingBill.findFirst({ where: { id, branchId }, include: billWithItems });
  },

  async createBill(data: Prisma.BillingBillUncheckedCreateInput, db: Db = prisma) {
    return db.billingBill.create({ data, include: billWithItems });
  },

  async updateBill(id: string, data: Prisma.BillingBillUncheckedUpdateInput, db: Db, expectedVersion?: number) {
    return db.billingBill.update({ where: { id, ...versionWhere(expectedVersion) }, data: { ...data, ...bumpVersion }, include: billWithItems });
  },

  async replaceItems(billId: string, items: Prisma.BillingBillItemCreateManyInput[], db: Db) {
    await db.billingBillItem.updateMany({ where: { billId, ...liveItems }, data: { deletedAt: new Date() } });
    await db.billingBillItem.createMany({ data: items });
  },

  // Adds to (or, with a negative amount, takes from) what was paid on a final bill, only while
  // the result stays between 0 and the total. Returns false when it would not, so two cashiers
  // cannot together take more than the bill. The version goes up too, so a cancel that loaded
  // the bill before this payment is refused.
  async changePaid(billId: string, amountMinor: number, db: Db) {
    const count = await db.$executeRaw`
      UPDATE billing.billing_bill SET paid_minor = paid_minor + ${amountMinor}, version = version + 1, updated_at = now()
      WHERE id = ${billId}::uuid AND status = 'FINAL'
        AND paid_minor + ${amountMinor} >= 0 AND paid_minor + ${amountMinor} <= total_minor - credited_minor`;
    return count === 1;
  },

  // ---- Payments ----

  // Serialises money movements for one patient (deposit balance checks) until the transaction ends.
  async lockPatientAccount(patientId: string, db: Db) {
    await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`billing:${patientId}`}))`;
  },

  async createPayment(data: Prisma.BillingPaymentUncheckedCreateInput, db: Db) {
    return db.billingPayment.create({ data, include: paymentInclude });
  },

  async listPayments(branchId: string, query: ListPaymentsQuery, received: DateRange, userId?: string) {
    const where: Prisma.BillingPaymentWhereInput = {
      branchId,
      ...(query.mine && userId ? { createdBy: userId } : {}),
      patientId: query.patientId,
      billId: query.billId,
      kind: query.kind,
      mode: query.mode,
      receivedAt: between(received),
      ...(query.search ? { receiptNumber: { contains: query.search, mode: 'insensitive' } } : {}),
    };
    const [rows, total] = await prisma.$transaction([
      prisma.billingPayment.findMany({
        where,
        include: paymentInclude,
        orderBy: orderByFor<string, Prisma.BillingPaymentOrderByWithRelationInput>(
          query.sort,
          { receivedAt: (d) => ({ receivedAt: d }), amountMinor: (d) => ({ amountMinor: d }) },
          [{ receivedAt: 'desc' }, { id: 'desc' }],
        ),
        ...skipTake(query),
      }),
      prisma.billingPayment.count({ where }),
    ]);
    return { rows, total };
  },

  async findPayment(branchId: string, id: string, db: Db = prisma) {
    return db.billingPayment.findFirst({ where: { id, branchId }, include: paymentInclude });
  },

  async paymentsForBill(billId: string, db: Db = prisma) {
    return db.billingPayment.findMany({ where: { billId }, include: paymentInclude, orderBy: { receivedAt: 'asc' } });
  },

  // Deposits in, less what was used on bills (ADVANCE payments) and refunded from the deposit,
  // plus bill refunds put back into the deposit.
  async depositBalance(branchId: string, patientId: string, db: Db = prisma) {
    const [row] = await db.$queryRaw<{ balance: bigint | null }[]>`
      SELECT SUM(CASE
        WHEN kind = 'DEPOSIT' THEN amount_minor
        WHEN kind = 'PAYMENT' AND mode = 'ADVANCE' THEN -amount_minor
        WHEN kind = 'REFUND' AND bill_id IS NULL THEN -amount_minor
        WHEN kind = 'REFUND' AND bill_id IS NOT NULL AND mode = 'ADVANCE' THEN amount_minor
        ELSE 0 END) AS balance
      FROM billing.billing_payment
      WHERE branch_id = ${branchId}::uuid AND patient_id = ${patientId}::uuid`;
    return Number(row?.balance ?? 0);
  },

  // FINAL bills of a patient that still have money due, leaving out inpatient running bills and one bill.
  async unpaidFinalBills(branchId: string, patientId: string, excludeBillId: string | null, db: Db = prisma) {
    const rows = await db.billingBill.findMany({
      where: {
        branchId,
        patientId,
        status: 'FINAL',
        source: { not: 'IPD' },
        ...(excludeBillId ? { id: { not: excludeBillId } } : {}),
      },
      select: { id: true, billNumber: true, source: true, note: true, totalMinor: true, paidMinor: true, creditedMinor: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
      take: 100,
    });
    return rows.filter((r) => r.totalMinor - r.creditedMinor - r.paidMinor > 0);
  },

  // The live bill of a patient with exactly this note (an appointment's fee bill), if any.
  async findLiveBillByNote(branchId: string, patientId: string, note: string, db: Db = prisma) {
    return db.billingBill.findFirst({ where: { branchId, patientId, note, status: { not: 'CANCELLED' } }, select: { id: true, status: true }, orderBy: { createdAt: 'desc' } });
  },

  async liveBillsByNotes(branchId: string, notes: string[]) {
    return prisma.billingBill.findMany({ where: { branchId, note: { in: notes }, status: { not: 'CANCELLED' } }, select: { id: true, note: true, status: true, totalMinor: true, creditedMinor: true, paidMinor: true } });
  },

  // Draft bills of a patient other than the stay's running bill: walk-in consultation, lab, pharmacy ...
  async draftBills(branchId: string, patientId: string, excludeBillId: string | null, db: Db = prisma) {
    return db.billingBill.findMany({
      where: { branchId, patientId, status: 'DRAFT', source: { not: 'IPD' }, ...(excludeBillId ? { id: { not: excludeBillId } } : {}) },
      select: { id: true, source: true, note: true, totalMinor: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
      take: 100,
    });
  },

  // ---- Patient account ----

  async accountTotals(branchId: string, patientId: string) {
    const [final, drafts, unpaid, last] = await prisma.$transaction([
      prisma.billingBill.aggregate({ where: { branchId, patientId, status: 'FINAL' }, _sum: { totalMinor: true, paidMinor: true } }),
      prisma.billingBill.count({ where: { branchId, patientId, status: 'DRAFT' } }),
      prisma.billingBill.count({ where: { branchId, patientId, status: 'FINAL', paidMinor: { lt: prisma.billingBill.fields.totalMinor } } }),
      prisma.billingPayment.findFirst({ where: { branchId, patientId }, orderBy: { receivedAt: 'desc' }, select: { receivedAt: true } }),
    ]);
    return {
      billedMinor: final._sum.totalMinor ?? 0,
      paidMinor: final._sum.paidMinor ?? 0,
      draftBills: drafts,
      unpaidBills: unpaid,
      lastPaymentAt: last?.receivedAt ?? null,
    };
  },

  async servicesUsed(branchId: string, patientId: string, query: PatientServicesQuery) {
    const where: Prisma.BillingBillItemWhereInput = { branchId, ...liveItems, bill: { patientId, status: { not: 'CANCELLED' } } };
    const [rows, total] = await prisma.$transaction([
      prisma.billingBillItem.findMany({
        where,
        include: { bill: { select: { id: true, billNumber: true, status: true } } },
        orderBy: [{ createdAt: 'desc' }, { position: 'asc' }],
        ...skipTake(query),
      }),
      prisma.billingBillItem.count({ where }),
    ]);
    return { rows, total };
  },

  // ---- What the patient sees through a shared link ----

  async finalBillsFor(branchId: string, patientId: string, take = 50) {
    return prisma.billingBill.findMany({
      where: { branchId, patientId, status: 'FINAL' },
      include: { items: { where: liveItems, orderBy: { position: 'asc' }, select: { name: true, quantity: true, totalMinor: true } } },
      orderBy: { finalisedAt: 'desc' },
      take,
    });
  },

  async paymentsFor(branchId: string, patientId: string, take = 50) {
    return prisma.billingPayment.findMany({ where: { branchId, patientId }, include: paymentInclude, orderBy: { receivedAt: 'desc' }, take });
  },

  // ---- Collections ----

  // OPD bills made on a day that still have a balance: how many, and how much the patients owe.
  async feesPending(branchId: string, range: Required<DateRange>) {
    return prisma.$queryRaw<{ count: bigint; due: bigint | null }[]>`
      SELECT COUNT(*) AS count,
             SUM(GREATEST(total_minor - payer_share_minor - credited_minor - paid_minor, 0)) AS due
      FROM billing.billing_bill
      WHERE branch_id = ${branchId}::uuid AND source = 'OPD' AND status = 'FINAL'
        AND created_at >= ${range.start} AND created_at < ${range.end}
        AND total_minor - payer_share_minor - credited_minor - paid_minor > 0`;
  },

  async collectionsByMode(branchId: string, range: Required<DateRange>) {
    return prisma.$queryRaw<{ mode: string; received: bigint | null; refunded: bigint | null; count: bigint }[]>`
      SELECT mode::text AS mode,
             SUM(amount_minor) FILTER (WHERE kind <> 'REFUND') AS received,
             SUM(amount_minor) FILTER (WHERE kind = 'REFUND') AS refunded,
             COUNT(*) AS count
      FROM billing.billing_payment
      WHERE branch_id = ${branchId}::uuid AND received_at >= ${range.start} AND received_at < ${range.end}
      GROUP BY mode`;
  },

  // One user's payments in a time range, by mode (for closing a desk shift).
  async shiftCashByMode(branchId: string, userId: string, range: Required<DateRange>) {
    return prisma.$queryRaw<{ mode: string; received: bigint | null; refunded: bigint | null; count: bigint }[]>`
      SELECT mode::text AS mode,
             SUM(amount_minor) FILTER (WHERE kind <> 'REFUND') AS received,
             SUM(amount_minor) FILTER (WHERE kind = 'REFUND') AS refunded,
             COUNT(*) AS count
      FROM billing.billing_payment
      WHERE branch_id = ${branchId}::uuid AND created_by = ${userId}::uuid
        AND received_at >= ${range.start} AND received_at < ${range.end}
      GROUP BY mode`;
  },

  // ---- Shift sign-offs ----

  async createShiftHandover(data: Prisma.BillingShiftHandoverUncheckedCreateInput, db: Db = prisma) {
    return db.billingShiftHandover.create({ data });
  },

  async listShiftHandovers(branchId: string, page: { page: number; pageSize: number }, userId?: string) {
    const where: Prisma.BillingShiftHandoverWhereInput = { branchId, ...(userId ? { userId } : {}) };
    const [rows, total] = await prisma.$transaction([
      prisma.billingShiftHandover.findMany({ where, orderBy: { shiftEnd: 'desc' }, skip: (page.page - 1) * page.pageSize, take: page.pageSize }),
      prisma.billingShiftHandover.count({ where }),
    ]);
    return { rows, total };
  },

  // ---- For reports (read-only aggregates) ----

  // Live lines of bills finalised in the range, summed per bill and service.
  async revenueLines(branchId: string, range: Required<DateRange>) {
    return prisma.$queryRaw<{ billId: string; serviceId: string | null; code: string; name: string; category: string; quantity: bigint; total: bigint; tax: bigint }[]>`
      SELECT i.bill_id AS "billId", i.service_id AS "serviceId", i.code, i.name, i.category,
             SUM(i.quantity)::bigint AS quantity, SUM(i.total_minor)::bigint AS total, SUM(i.tax_minor)::bigint AS tax
      FROM billing.billing_bill_item i
      JOIN billing.billing_bill b ON b.id = i.bill_id
      WHERE b.branch_id = ${branchId}::uuid AND b.status = 'FINAL' AND i.deleted_at IS NULL
        AND b.finalised_at >= ${range.start} AND b.finalised_at < ${range.end}
      GROUP BY i.bill_id, i.service_id, i.code, i.name, i.category`;
  },

  // Credit notes issued in the range, with their bill's source and tax share (for the day-end journal).
  async creditNotesIssued(branchId: string, range: Required<DateRange>) {
    return prisma.$queryRaw<{ source: string; amount: number; tax: number; total: number }[]>`
      SELECT b.source::text AS source, n.amount_minor AS amount, b.tax_minor AS tax, b.total_minor AS total
      FROM billing.billing_credit_note n
      JOIN billing.billing_bill b ON b.id = n.bill_id
      WHERE n.branch_id = ${branchId}::uuid AND n.issued_at >= ${range.start} AND n.issued_at < ${range.end}`;
  },

  // Final bills with money still due (paid_minor is payments less refunds).
  // Money still to collect, one row per patient: what the patient owes on final bills, the drafts not
  // yet finalised, and running stays (their amount grows, so the service works it out).
  async toCollectPatients(branchId: string, q: { skip: number; take: number; search?: string; patientIds: string[] }) {
    const owed = Prisma.sql`(total_minor - payer_share_minor - credited_minor - paid_minor)`;
    const running = Prisma.sql`(status = 'DRAFT' AND source = 'IPD')`;
    const open = Prisma.sql`branch_id = ${branchId}::uuid AND (${running} OR (status <> 'CANCELLED' AND ${owed} > 0))`;
    const like = `%${(q.search ?? '').replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    // A search picks patients (by name, MRN, phone or bill number); all their open bills are counted.
    const where = q.search
      ? Prisma.sql`${open} AND (patient_id = ANY(${q.patientIds}::uuid[]) OR patient_id IN (SELECT patient_id FROM billing.billing_bill WHERE branch_id = ${branchId}::uuid AND bill_number ILIKE ${like}))`
      : open;
    const due = Prisma.sql`CASE WHEN ${running} THEN 0 ELSE ${owed} END`;
    const [rows, totals] = await Promise.all([
      prisma.$queryRaw<{ patientId: string; dueMinor: bigint; billIds: string[] }[]>`
        SELECT patient_id AS "patientId", SUM(${due}) AS "dueMinor", array_agg(id::text ORDER BY created_at) AS "billIds"
        FROM billing.billing_bill WHERE ${where}
        GROUP BY patient_id ORDER BY MAX(created_at) DESC LIMIT ${q.take} OFFSET ${q.skip}`,
      prisma.$queryRaw<{ count: bigint; due: bigint | null }[]>`
        SELECT COUNT(DISTINCT patient_id) AS count, SUM(${due}) AS due FROM billing.billing_bill WHERE ${where}`,
    ]);
    return {
      rows: rows.map((r) => ({ patientId: r.patientId, dueMinor: Number(r.dueMinor), billIds: r.billIds })),
      total: Number(totals[0]?.count ?? 0),
      dueMinor: Number(totals[0]?.due ?? 0),
    };
  },

  async openBills(branchId: string, ids: string[]) {
    return prisma.billingBill.findMany({
      where: { branchId, id: { in: ids } },
      select: { id: true, billNumber: true, status: true, source: true, totalMinor: true, payerShareMinor: true, creditedMinor: true, paidMinor: true, createdAt: true, items: { select: { category: true } } },
      orderBy: { createdAt: 'asc' },
    });
  },

  async pendingDues(
    branchId: string,
    q: { skip: number; take: number; search?: string; sort?: { field: 'dueMinor' | 'finalisedAt' | 'billNumber'; direction: 'asc' | 'desc' } },
    finalised: DateRange,
  ) {
    const conditions = [Prisma.sql`branch_id = ${branchId}::uuid`, Prisma.sql`status = 'FINAL'`, Prisma.sql`paid_minor + credited_minor < total_minor`];
    if (q.search) conditions.push(Prisma.sql`bill_number ILIKE ${`%${q.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`}`);
    if (finalised.start) conditions.push(Prisma.sql`finalised_at >= ${finalised.start}`);
    if (finalised.end) conditions.push(Prisma.sql`finalised_at < ${finalised.end}`);
    const where = Prisma.join(conditions, ' AND ');
    const column = { dueMinor: Prisma.sql`(total_minor - credited_minor - paid_minor)`, finalisedAt: Prisma.sql`finalised_at`, billNumber: Prisma.sql`bill_number` }[q.sort?.field ?? 'dueMinor'];
    const direction = Prisma.raw((q.sort?.direction ?? 'desc') === 'desc' ? 'DESC' : 'ASC');
    const [rows, totals] = await Promise.all([
      prisma.$queryRaw<{ id: string; billNumber: string; patientId: string; finalisedAt: Date; totalMinor: number; paidMinor: number; creditedMinor: number }[]>`
        SELECT id, bill_number AS "billNumber", patient_id AS "patientId", finalised_at AS "finalisedAt",
               total_minor AS "totalMinor", paid_minor AS "paidMinor", credited_minor AS "creditedMinor"
        FROM billing.billing_bill WHERE ${where}
        ORDER BY ${column} ${direction}, id ASC
        LIMIT ${q.take} OFFSET ${q.skip}`,
      prisma.$queryRaw<{ count: bigint; due: bigint | null }[]>`
        SELECT COUNT(*)::bigint AS count, SUM(total_minor - credited_minor - paid_minor)::bigint AS due FROM billing.billing_bill WHERE ${where}`,
    ]);
    return { rows, total: Number(totals[0]?.count ?? 0), dueMinor: Number(totals[0]?.due ?? 0) };
  },

  // Count and total of final bills with money still due (for the staff home).
  async unpaidTotals(branchId: string) {
    const [row] = await prisma.$queryRaw<{ count: bigint; due: bigint | null }[]>`
      SELECT COUNT(*)::bigint AS count, SUM(total_minor - credited_minor - paid_minor)::bigint AS due
      FROM billing.billing_bill
      WHERE branch_id = ${branchId}::uuid AND status = 'FINAL' AND paid_minor + credited_minor < total_minor`;
    return { count: Number(row?.count ?? 0), dueMinor: Number(row?.due ?? 0) };
  },

  // Payments taken in the range, by the user who recorded them and the mode.
  async collectionByUserAndMode(branchId: string, range: Required<DateRange>) {
    return prisma.$queryRaw<{ userId: string | null; mode: string; received: bigint | null; refunded: bigint | null; count: bigint }[]>`
      SELECT created_by AS "userId", mode::text AS mode,
             SUM(amount_minor) FILTER (WHERE kind <> 'REFUND') AS received,
             SUM(amount_minor) FILTER (WHERE kind = 'REFUND') AS refunded,
             COUNT(*) AS count
      FROM billing.billing_payment
      WHERE branch_id = ${branchId}::uuid AND received_at >= ${range.start} AND received_at < ${range.end}
      GROUP BY created_by, mode`;
  },

  // Draft bills, oldest first.
  async draftBillsReport(branchId: string, q: { skip: number; take: number; search?: string }) {
    const where: Prisma.BillingBillWhereInput = {
      branchId,
      status: 'DRAFT',
      ...(q.search ? { note: { contains: q.search, mode: 'insensitive' } } : {}),
    };
    const [rows, total, sum] = await prisma.$transaction([
      prisma.billingBill.findMany({ where, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], skip: q.skip, take: q.take }),
      prisma.billingBill.count({ where }),
      prisma.billingBill.aggregate({ where, _sum: { totalMinor: true } }),
    ]);
    return { rows, total, totalMinor: sum._sum.totalMinor ?? 0 };
  },

  // Bills among these ids that are not cancelled and still have a balance.
  async billsWithBalance(branchId: string, ids: string[]) {
    return prisma.$queryRaw<{ id: string; billNumber: string | null; totalMinor: number; paidMinor: number; creditedMinor: number }[]>`
      SELECT id, bill_number AS "billNumber", total_minor AS "totalMinor", paid_minor AS "paidMinor", credited_minor AS "creditedMinor"
      FROM billing.billing_bill
      WHERE branch_id = ${branchId}::uuid AND id = ANY(${ids}::uuid[]) AND status <> 'CANCELLED'
        AND paid_minor + credited_minor < total_minor`;
  },
};
