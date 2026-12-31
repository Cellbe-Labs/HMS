import { prisma, type Db } from '../../database/client.ts';

type Range = { start: Date; end: Date };
type Row = { id: string; number: string; at: Date; total: bigint | null; tax: bigint | null };

// Pharmacy documents the books post one by one (see pharmacy.accounting.service.ts). Read-only.
// Patient sales live on a bill, so billing posts them; only walk-in counter sales (no bill) are here.
export const pharmacyAccountingRepository = {
  async counterSales(branchId: string, range: Range, db: Db = prisma) {
    return db.$queryRaw<Row[]>`
      SELECT s.id, s.sale_number AS number, s.created_at AS "at", s.total_minor::bigint AS total, s.tax_minor::bigint AS tax
      FROM pharmacy.pharmacy_sale s
      WHERE s.branch_id = ${branchId}::uuid AND s.bill_id IS NULL AND s.credit_client_name IS NULL AND s.status = 'COMPLETED' AND s.created_at >= ${range.start} AND s.created_at < ${range.end}`;
  },

  // The GST share of a return is the sale's tax share of the returned amount.
  async counterReturns(branchId: string, range: Range, db: Db = prisma) {
    return db.$queryRaw<Row[]>`
      SELECT r.id, r.return_number AS number, r.created_at AS "at", r.total_minor::bigint AS total,
             (CASE WHEN s.total_minor > 0 THEN ROUND(r.total_minor::numeric * s.tax_minor / s.total_minor) ELSE 0 END)::bigint AS tax
      FROM pharmacy.pharmacy_return r
      JOIN pharmacy.pharmacy_sale s ON s.id = r.sale_id
      WHERE r.branch_id = ${branchId}::uuid AND s.bill_id IS NULL AND r.created_at >= ${range.start} AND r.created_at < ${range.end}`;
  },

  // tax_minor is read through to_jsonb so this works before and after goods-received notes carry GST;
  // total_minor includes it.
  async purchases(branchId: string, range: Range, db: Db = prisma) {
    return db.$queryRaw<Row[]>`
      SELECT p.id, p.purchase_number AS number, p.received_at AS "at", p.total_minor::bigint AS total,
             COALESCE((to_jsonb(p) ->> 'tax_minor')::bigint, 0) AS tax
      FROM pharmacy.pharmacy_purchase p
      WHERE p.branch_id = ${branchId}::uuid AND p.received_at >= ${range.start} AND p.received_at < ${range.end}`;
  },

  async supplierCredits(branchId: string, range: Range, db: Db = prisma) {
    return db.$queryRaw<Row[]>`
      SELECT r.id, r.return_number AS number, r.credited_at AS "at", r.credit_amount_minor::bigint AS total, 0::bigint AS tax
      FROM pharmacy.pharmacy_supplier_return r
      WHERE r.branch_id = ${branchId}::uuid AND r.status = 'CREDITED' AND r.deleted_at IS NULL AND r.credit_amount_minor > 0
        AND r.credited_at >= ${range.start} AND r.credited_at < ${range.end}`;
  },

  // Stock lost: expired, wasted or removed, and counted short, valued at the batch cost.
  async stockLosses(branchId: string, range: Range, db: Db = prisma) {
    return db.$queryRaw<Row[]>`
      SELECT a.id, a.adjustment_number AS number, a.created_at AS "at", (ABS(a.quantity_change)::bigint * b.unit_cost_minor)::bigint AS total, 0::bigint AS tax
      FROM pharmacy.pharmacy_adjustment a
      JOIN pharmacy.pharmacy_batch b ON b.id = a.batch_id
      WHERE a.branch_id = ${branchId}::uuid AND a.quantity_change < 0 AND a.kind IN ('WRITE_OFF_EXPIRED', 'WASTAGE', 'REMOVE', 'COUNT')
        AND b.unit_cost_minor > 0 AND a.created_at >= ${range.start} AND a.created_at < ${range.end}`;
  },
};
