import { z } from 'zod';

export const PHARMACY_REPORT_KEYS = [
  'stock-valuation',
  'movers',
  'analysis',
  'sales-register',
  'purchase-register',
  'margin',
  'doctor-sales',
  'patient-ledger',
  'gst-hsn',
  'gstr1',
  'gstr3b',
  'scheduled',
  'day-end',
  'expiry-list',
  'stock-statement',
  'price-list',
] as const;
export type PharmacyReportKey = (typeof PHARMACY_REPORT_KEYS)[number];

export const pharmacyReportParams = z.object({ report: z.enum(PHARMACY_REPORT_KEYS) });

const day = z.iso.date('Enter a date as YYYY-MM-DD');

export const pharmacyReportQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  // Print views ask for up to 5000 rows at once.
  pageSize: z.coerce.number().int().min(1).max(5000).default(50),
  search: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((v) => v || undefined),
  from: day.optional(),
  to: day.optional(),
  by: z.enum(['medicine', 'batch', 'day', 'month', 'abc', 'ved']).optional(),
  mode: z.enum(['fast', 'slow', 'dead']).optional(),
  days: z.coerce.number().int().min(1).max(730).optional(),
  patientId: z.uuid().optional(),
  schedule: z.enum(['H', 'H1', 'X', 'NDPS']).optional(),
});
export type PharmacyReportQuery = z.infer<typeof pharmacyReportQuery>;
