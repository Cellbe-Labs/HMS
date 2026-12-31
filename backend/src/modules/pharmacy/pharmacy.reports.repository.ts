// Read-only pharmacy report queries. Everything is aggregated in the database and capped, so a
// report never loads a whole table into memory. Money is integer paise.
import { prisma, Prisma } from '../../database/client.ts';

export interface DateWindow {
  start: Date;
  end: Date;
}

export const REPORT_ROW_CAP = 20_000;
const n = (v: bigint | number | null | undefined) => Number(v ?? 0);
const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export const pharmacyReportsRepository = {
  async stockByMedicine(branchId: string, search?: string) {
    const rows = await prisma.$queryRaw<{ code: string; name: string; strength: string | null; unit: string; batches: bigint; qty: bigint; cost: bigint; mrp: bigint }[]>`
      SELECT m.code, m.name, m.strength, m.unit, COUNT(b.id)::bigint AS batches, SUM(b.quantity)::bigint AS qty,
             SUM(b.quantity::bigint * b.unit_cost_minor)::bigint AS cost, SUM(b.quantity::bigint * b.mrp_minor)::bigint AS mrp
      FROM pharmacy.pharmacy_medicine m
      JOIN pharmacy.pharmacy_batch b ON b.medicine_id = m.id AND b.quantity > 0
      WHERE m.branch_id = ${branchId}::uuid ${search ? Prisma.sql`AND (m.name ILIKE ${like(search)} OR m.code ILIKE ${like(search)})` : Prisma.empty}
      GROUP BY m.id ORDER BY cost DESC, m.name LIMIT ${REPORT_ROW_CAP}`;
    return rows.map((r) => ({ ...r, batches: n(r.batches), qty: n(r.qty), cost: n(r.cost), mrp: n(r.mrp) }));
  },

  async stockByBatch(branchId: string, search?: string) {
    const rows = await prisma.$queryRaw<{ code: string; name: string; batch: string; expiry: string; qty: number; unitCost: number; unitMrp: number; cost: bigint; mrp: bigint }[]>`
      SELECT m.code, m.name, b.batch_number AS batch, b.expiry_date::text AS expiry, b.quantity AS qty,
             b.unit_cost_minor AS "unitCost", b.mrp_minor AS "unitMrp",
             (b.quantity::bigint * b.unit_cost_minor)::bigint AS cost, (b.quantity::bigint * b.mrp_minor)::bigint AS mrp
      FROM pharmacy.pharmacy_batch b JOIN pharmacy.pharmacy_medicine m ON m.id = b.medicine_id
      WHERE b.branch_id = ${branchId}::uuid AND b.quantity > 0 ${search ? Prisma.sql`AND (m.name ILIKE ${like(search)} OR m.code ILIKE ${like(search)} OR b.batch_number ILIKE ${like(search)})` : Prisma.empty}
      ORDER BY m.name, b.expiry_date LIMIT ${REPORT_ROW_CAP}`;
    return rows.map((r) => ({ ...r, cost: n(r.cost), mrp: n(r.mrp) }));
  },

  // Active medicines with stock or sales: units sold since `since`, and the last sale ever.
  async movers(branchId: string, since: Date, timezone: string) {
    const rows = await prisma.$queryRaw<{ code: string; name: string; unit: string; onHand: number; sold: bigint; lastSold: string | null; cost: bigint }[]>`
      SELECT m.code, m.name, m.unit, m.quantity_on_hand AS "onHand", COALESCE(s.sold, 0)::bigint AS sold,
             to_char(s.last_sold AT TIME ZONE ${timezone}, 'YYYY-MM-DD') AS "lastSold",
             COALESCE((SELECT SUM(b.quantity::bigint * b.unit_cost_minor) FROM pharmacy.pharmacy_batch b WHERE b.medicine_id = m.id AND b.quantity > 0), 0)::bigint AS cost
      FROM pharmacy.pharmacy_medicine m
      LEFT JOIN (
        SELECT sl.medicine_id, SUM(sl.quantity) FILTER (WHERE sa.created_at >= ${since}) AS sold, MAX(sa.created_at) AS last_sold
        FROM pharmacy.pharmacy_sale_line sl JOIN pharmacy.pharmacy_sale sa ON sa.id = sl.sale_id
        WHERE sa.branch_id = ${branchId}::uuid AND sa.status = 'COMPLETED'
        GROUP BY sl.medicine_id
      ) s ON s.medicine_id = m.id
      WHERE m.branch_id = ${branchId}::uuid AND m.deleted_at IS NULL AND m.is_active
      ORDER BY sold DESC, m.name LIMIT ${REPORT_ROW_CAP}`;
    return rows.map((r) => ({ ...r, sold: n(r.sold), cost: n(r.cost) }));
  },

  // Sales value per medicine in the window (before tax), with its VED class when set.
  async salesValueByMedicine(branchId: string, w: DateWindow) {
    const rows = await prisma.$queryRaw<{ code: string; name: string; ved: string | null; qty: bigint; value: bigint }[]>`
      SELECT m.code, m.name, m.ved_class AS ved, SUM(sl.quantity)::bigint AS qty, SUM(sl.total_minor - sl.tax_minor)::bigint AS value
      FROM pharmacy.pharmacy_sale_line sl
      JOIN pharmacy.pharmacy_sale sa ON sa.id = sl.sale_id
      JOIN pharmacy.pharmacy_medicine m ON m.id = sl.medicine_id
      WHERE sa.branch_id = ${branchId}::uuid AND sa.status = 'COMPLETED' AND sa.created_at >= ${w.start} AND sa.created_at < ${w.end}
      GROUP BY m.id ORDER BY value DESC LIMIT ${REPORT_ROW_CAP}`;
    return rows.map((r) => ({ ...r, qty: n(r.qty), value: n(r.value) }));
  },

  async salesRegister(branchId: string, w: DateWindow, timezone: string, search?: string) {
    const rows = await prisma.$queryRaw<{ id: string; number: string; day: string; patientId: string | null; visitId: string | null; subtotal: number; tax: number; total: number }[]>`
      SELECT id, sale_number AS number, to_char(created_at AT TIME ZONE ${timezone}, 'YYYY-MM-DD') AS day,
             patient_id AS "patientId", prescription_id AS "visitId", subtotal_minor AS subtotal, tax_minor AS tax, total_minor AS total
      FROM pharmacy.pharmacy_sale
      WHERE branch_id = ${branchId}::uuid AND status = 'COMPLETED' AND created_at >= ${w.start} AND created_at < ${w.end}
        ${search ? Prisma.sql`AND sale_number ILIKE ${like(search)}` : Prisma.empty}
      ORDER BY created_at, sale_number LIMIT ${REPORT_ROW_CAP}`;
    return rows;
  },

  async purchaseRegister(branchId: string, w: DateWindow, timezone: string, search?: string) {
    return prisma.$queryRaw<{ id: string; number: string; day: string; supplierId: string; invoiceNumber: string | null; invoiceDate: string | null; total: number; lines: bigint }[]>`
      SELECT p.id, p.purchase_number AS number, to_char(p.received_at AT TIME ZONE ${timezone}, 'YYYY-MM-DD') AS day,
             p.supplier_id AS "supplierId", p.supplier_invoice_number AS "invoiceNumber", p.invoice_date::text AS "invoiceDate",
             p.total_minor AS total, (SELECT COUNT(*) FROM pharmacy.pharmacy_purchase_line pl WHERE pl.purchase_id = p.id)::bigint AS lines
      FROM pharmacy.pharmacy_purchase p
      WHERE p.branch_id = ${branchId}::uuid AND p.received_at >= ${w.start} AND p.received_at < ${w.end}
        ${search ? Prisma.sql`AND (p.purchase_number ILIKE ${like(search)} OR p.supplier_invoice_number ILIKE ${like(search)})` : Prisma.empty}
      ORDER BY p.received_at, p.purchase_number LIMIT ${REPORT_ROW_CAP}`;
  },

  // Revenue (before tax) against batch cost, by medicine, day or month.
  async margin(branchId: string, w: DateWindow, timezone: string, by: 'medicine' | 'day' | 'month') {
    const label =
      by === 'medicine' ? Prisma.sql`m.name` : by === 'day' ? Prisma.sql`to_char(sa.created_at AT TIME ZONE ${timezone}, 'YYYY-MM-DD')` : Prisma.sql`to_char(sa.created_at AT TIME ZONE ${timezone}, 'YYYY-MM')`;
    const code = by === 'medicine' ? Prisma.sql`m.code` : Prisma.sql`NULL::text`;
    const group = by === 'medicine' ? Prisma.sql`m.id, m.name, m.code` : Prisma.sql`1`;
    const order = by === 'medicine' ? Prisma.sql`revenue DESC` : Prisma.sql`label`;
    const rows = await prisma.$queryRaw<{ label: string; code: string | null; qty: bigint; revenue: bigint; cost: bigint }[]>`
      SELECT ${label} AS label, ${code} AS code, SUM(sl.quantity)::bigint AS qty,
             SUM(sl.total_minor - sl.tax_minor)::bigint AS revenue, SUM(sl.quantity::bigint * b.unit_cost_minor)::bigint AS cost
      FROM pharmacy.pharmacy_sale_line sl
      JOIN pharmacy.pharmacy_sale sa ON sa.id = sl.sale_id
      JOIN pharmacy.pharmacy_batch b ON b.id = sl.batch_id
      JOIN pharmacy.pharmacy_medicine m ON m.id = sl.medicine_id
      WHERE sa.branch_id = ${branchId}::uuid AND sa.status = 'COMPLETED' AND sa.created_at >= ${w.start} AND sa.created_at < ${w.end}
      GROUP BY ${group} ORDER BY ${order} LIMIT ${REPORT_ROW_CAP}`;
    return rows.map((r) => ({ ...r, qty: n(r.qty), revenue: n(r.revenue), cost: n(r.cost) }));
  },

  async salesByVisit(branchId: string, w: DateWindow) {
    const rows = await prisma.$queryRaw<{ visitId: string | null; count: bigint; total: bigint }[]>`
      SELECT prescription_id AS "visitId", COUNT(*)::bigint AS count, SUM(total_minor)::bigint AS total
      FROM pharmacy.pharmacy_sale
      WHERE branch_id = ${branchId}::uuid AND status = 'COMPLETED' AND created_at >= ${w.start} AND created_at < ${w.end}
      GROUP BY prescription_id LIMIT ${REPORT_ROW_CAP}`;
    return rows.map((r) => ({ visitId: r.visitId, count: n(r.count), total: n(r.total) }));
  },

  async patientSales(branchId: string, patientId: string, w: DateWindow) {
    return prisma.pharmacySale.findMany({
      where: { branchId, patientId, status: 'COMPLETED', createdAt: { gte: w.start, lt: w.end } },
      orderBy: { createdAt: 'asc' },
      take: REPORT_ROW_CAP,
      select: { id: true, saleNumber: true, createdAt: true, totalMinor: true, prescriptionId: true },
    });
  },

  async patientReturns(branchId: string, patientId: string, w: DateWindow) {
    return prisma.pharmacyReturn.findMany({
      where: { branchId, patientId, createdAt: { gte: w.start, lt: w.end } },
      orderBy: { createdAt: 'asc' },
      take: REPORT_ROW_CAP,
      select: { id: true, returnNumber: true, createdAt: true, totalMinor: true },
    });
  },

  // Net taxable value and GST by HSN and rate: sales minus returns (a return's refund is GST-inclusive).
  async gstLines(branchId: string, w: DateWindow) {
    const [sales, returns] = await Promise.all([
      prisma.$queryRaw<{ hsn: string; rate: number; taxable: bigint; tax: bigint }[]>`
        SELECT COALESCE(sl.hsn_code, '') AS hsn, sl.tax_percent AS rate, SUM(sl.total_minor - sl.tax_minor)::bigint AS taxable, SUM(sl.tax_minor)::bigint AS tax
        FROM pharmacy.pharmacy_sale_line sl JOIN pharmacy.pharmacy_sale sa ON sa.id = sl.sale_id
        WHERE sa.branch_id = ${branchId}::uuid AND sa.status = 'COMPLETED' AND sa.created_at >= ${w.start} AND sa.created_at < ${w.end}
        GROUP BY 1, 2`,
      prisma.$queryRaw<{ hsn: string; rate: number; gross: bigint }[]>`
        SELECT COALESCE(sl.hsn_code, m.hsn_code, '') AS hsn, COALESCE(sl.tax_percent, m.tax_percent) AS rate, SUM(rl.refund_minor)::bigint AS gross
        FROM pharmacy.pharmacy_return_line rl
        JOIN pharmacy.pharmacy_return r ON r.id = rl.return_id
        JOIN pharmacy.pharmacy_medicine m ON m.id = rl.medicine_id
        LEFT JOIN pharmacy.pharmacy_sale_line sl ON sl.id = rl.sale_line_id
        WHERE r.branch_id = ${branchId}::uuid AND r.created_at >= ${w.start} AND r.created_at < ${w.end}
        GROUP BY 1, 2`,
    ]);
    return { sales: sales.map((r) => ({ ...r, taxable: n(r.taxable), tax: n(r.tax) })), returns: returns.map((r) => ({ ...r, gross: n(r.gross) })) };
  },

  async scheduledMovements(branchId: string, w: DateWindow, schedule?: 'H' | 'H1' | 'X' | 'NDPS') {
    return prisma.pharmacyControlledRegister.findMany({
      where: { branchId, entryType: { in: ['SALE', 'DISPENSE', 'RETURN'] }, createdAt: { gte: w.start, lt: w.end }, ...(schedule ? { schedule } : {}) },
      orderBy: { createdAt: 'asc' },
      take: REPORT_ROW_CAP,
      include: { medicine: { select: { name: true, strength: true } }, batch: { select: { batchNumber: true } } },
    });
  },

  async salesByCashier(branchId: string, w: DateWindow, timezone: string) {
    const rows = await prisma.$queryRaw<{ day: string; userId: string | null; count: bigint; total: bigint }[]>`
      SELECT to_char(created_at AT TIME ZONE ${timezone}, 'YYYY-MM-DD') AS day, created_by AS "userId", COUNT(*)::bigint AS count, SUM(total_minor)::bigint AS total
      FROM pharmacy.pharmacy_sale
      WHERE branch_id = ${branchId}::uuid AND status = 'COMPLETED' AND created_at >= ${w.start} AND created_at < ${w.end}
      GROUP BY 1, 2 LIMIT ${REPORT_ROW_CAP}`;
    return rows.map((r) => ({ ...r, count: n(r.count), total: n(r.total) }));
  },

  async returnsByCashier(branchId: string, w: DateWindow, timezone: string) {
    const rows = await prisma.$queryRaw<{ day: string; userId: string | null; count: bigint; total: bigint }[]>`
      SELECT to_char(created_at AT TIME ZONE ${timezone}, 'YYYY-MM-DD') AS day, created_by AS "userId", COUNT(*)::bigint AS count, SUM(total_minor)::bigint AS total
      FROM pharmacy.pharmacy_return
      WHERE branch_id = ${branchId}::uuid AND created_at >= ${w.start} AND created_at < ${w.end}
      GROUP BY 1, 2 LIMIT ${REPORT_ROW_CAP}`;
    return rows.map((r) => ({ ...r, count: n(r.count), total: n(r.total) }));
  },

  // Batches in stock expiring on or before `until` (expired included).
  async expiryList(branchId: string, until: string, search?: string) {
    const rows = await prisma.$queryRaw<{ code: string; name: string; batch: string; expiry: string; qty: number; unitCost: number; unitMrp: number }[]>`
      SELECT m.code, m.name, b.batch_number AS batch, b.expiry_date::text AS expiry, b.quantity AS qty, b.unit_cost_minor AS "unitCost", b.mrp_minor AS "unitMrp"
      FROM pharmacy.pharmacy_batch b JOIN pharmacy.pharmacy_medicine m ON m.id = b.medicine_id
      WHERE b.branch_id = ${branchId}::uuid AND b.quantity > 0 AND b.expiry_date <= ${until}::date
        ${search ? Prisma.sql`AND (m.name ILIKE ${like(search)} OR b.batch_number ILIKE ${like(search)})` : Prisma.empty}
      ORDER BY b.expiry_date, m.name LIMIT ${REPORT_ROW_CAP}`;
    return rows;
  },

  async stockStatement(branchId: string, search?: string) {
    const rows = await prisma.$queryRaw<{ code: string; name: string; strength: string | null; unit: string; onHand: number; reorder: number; cost: bigint }[]>`
      SELECT m.code, m.name, m.strength, m.unit, m.quantity_on_hand AS "onHand", m.reorder_level AS reorder,
             COALESCE((SELECT SUM(b.quantity::bigint * b.unit_cost_minor) FROM pharmacy.pharmacy_batch b WHERE b.medicine_id = m.id AND b.quantity > 0), 0)::bigint AS cost
      FROM pharmacy.pharmacy_medicine m
      WHERE m.branch_id = ${branchId}::uuid AND m.deleted_at IS NULL AND m.is_active
        ${search ? Prisma.sql`AND (m.name ILIKE ${like(search)} OR m.code ILIKE ${like(search)})` : Prisma.empty}
      ORDER BY m.name LIMIT ${REPORT_ROW_CAP}`;
    return rows.map((r) => ({ ...r, cost: n(r.cost) }));
  },

  async priceList(branchId: string, search?: string) {
    return prisma.pharmacyMedicine.findMany({
      where: {
        branchId,
        deletedAt: null,
        isActive: true,
        ...(search ? { OR: [{ name: { contains: search, mode: 'insensitive' } }, { code: { contains: search, mode: 'insensitive' } }] } : {}),
      },
      orderBy: { name: 'asc' },
      take: REPORT_ROW_CAP,
      select: { code: true, name: true, strength: true, form: true, unit: true, priceMinor: true, taxPercent: true, hsnCode: true, schedule: true },
    });
  },
};
