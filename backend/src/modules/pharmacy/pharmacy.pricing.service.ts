import { auditService, diffChanges } from '../../audit/index.ts';
import { businessRule, conflict, notFound } from '../../common/errors.ts';
import { assertVersion, staleRecord } from '../../common/optimistic-lock.ts';
import { toPage } from '../../common/pagination.ts';
import { prisma } from '../../database/client.ts';
import { usersService } from '../auth/index.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { pharmacyRepository as repo } from './pharmacy.repository.ts';
import { pricingRepository as pricing } from './pharmacy.pricing.repository.ts';
import { masterSummary } from './pharmacy.master.ts';
import { createMedicineBody, type CreateMedicineBody } from './pharmacy.schemas.ts';
import { IMPORT_COLUMNS, MAX_IMPORT_ROWS } from './pharmacy.pricing.schemas.ts';
import type {
  CreatePriceListBody,
  CreateSchemeBody,
  ImportMedicinesBody,
  ListPriceListsQuery,
  ListSchemesQuery,
  PriceListItemBody,
  UpdatePriceListBody,
  UpdateSchemeBody,
} from './pharmacy.pricing.schemas.ts';
import { expiryState, hospitalToday, scope, stamp } from './pharmacy.shared.ts';

const day = (d: Date) => d.toISOString().slice(0, 10);
const dateOf = (s: string) => new Date(`${s}T00:00:00.000Z`);

const priceListView = (r: { id: string; name: string; kind: string; discountPercent: number; isActive: boolean; version: number; _count: { items: number } }) => ({
  id: r.id,
  name: r.name,
  kind: r.kind,
  discountPercent: r.discountPercent,
  isActive: r.isActive,
  itemCount: r._count.items,
  version: r.version,
});

const schemeView = (r: { id: string; medicineId: string; buyQty: number; freeQty: number; fromDate: Date; toDate: Date | null; isActive: boolean; version: number }, m?: { code: string; name: string }) => ({
  id: r.id,
  medicineId: r.medicineId,
  medicineCode: m?.code ?? null,
  medicineName: m?.name ?? null,
  buyQty: r.buyQty,
  freeQty: r.freeQty,
  fromDate: day(r.fromDate),
  toDate: r.toDate ? day(r.toDate) : null,
  isActive: r.isActive,
  version: r.version,
});

// ---- CSV ----

// Splits CSV text into rows of cells: quoted cells may hold commas, quotes ("") and line breaks.
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

const csvEscape = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);

const toBool = (v: unknown) => {
  const t = String(v ?? '').trim().toLowerCase();
  if (t === '') return undefined;
  return ['true', 'yes', 'y', '1'].includes(t) ? true : ['false', 'no', 'n', '0'].includes(t) ? false : (t as never);
};

// A CSV row (keyed by column name) as the create-medicine body: the price is in rupees in the file.
export function rowToMedicineInput(raw: Record<string, unknown>) {
  const get = (k: string) => {
    const v = raw[k];
    return v === undefined || v === null || String(v).trim() === '' ? undefined : String(v).trim();
  };
  const rupees = get('price');
  const priceMinor = rupees === undefined ? undefined : Number.isFinite(Number(rupees)) ? Math.round(Number(rupees) * 100) : Number.NaN;
  const num = (k: string) => (get(k) === undefined ? undefined : Number(get(k)));
  return {
    code: get('code'),
    name: get('name'),
    genericName: get('genericName'),
    category: get('category'),
    form: get('form'),
    strength: get('strength'),
    unit: get('unit'),
    priceMinor,
    taxPercent: num('taxPercent'),
    hsnCode: get('hsnCode'),
    reorderLevel: num('reorderLevel'),
    manufacturer: get('manufacturer'),
    brandName: get('brandName'),
    composition: get('composition'),
    unitsPerPack: num('unitsPerPack'),
    packLabel: get('packLabel'),
    barcode: get('barcode'),
    rackLocation: get('rackLocation'),
    storageCondition: get('storageCondition')?.toUpperCase(),
    drugClass: get('drugClass'),
    vedClass: get('vedClass')?.toUpperCase(),
    schedule: get('schedule')?.toUpperCase(),
    inFormulary: toBool(get('inFormulary')),
  };
}

export const pricingService = {
  // ---- Price history ----

  async listPriceHistory(ctx: AuthedContext, medicineId: string, query: { page: number; pageSize: number }) {
    if (!(await repo.findMedicineById(ctx.user.branchId, medicineId))) throw notFound('Medicine');
    const { rows, total } = await pricing.listPriceChanges(ctx.user.branchId, medicineId, query);
    const names = await usersService.names(ctx, rows.map((r) => r.changedBy));
    return toPage(
      rows.map((r) => ({ id: r.id, field: r.field, oldValue: r.oldValue, newValue: r.newValue, reason: r.reason, changedByName: r.changedBy ? (names.get(r.changedBy) ?? null) : null, changedAt: r.changedAt.toISOString() })),
      total,
      query,
    );
  },

  // ---- Barcode lookup: a medicine's barcode, else a batch number ----

  async lookupBarcode(ctx: AuthedContext, code: string) {
    const { date: today } = await hospitalToday(ctx);
    const batchView = (b: { id: string; batchNumber: string; expiryDate: Date; quantity: number; mrpMinor: number; status: string; markdownPercent: number }) => ({
      id: b.id,
      batchNumber: b.batchNumber,
      expiryDate: day(b.expiryDate),
      quantity: b.quantity,
      mrpMinor: b.mrpMinor,
      status: b.status,
      markdownPercent: b.markdownPercent,
      ...expiryState(b.expiryDate, today),
    });
    const medicineView = (m: Parameters<typeof masterSummary>[0] & { id: string; code: string; name: string; genericName: string | null; form: string; strength: string | null; unit: string; priceMinor: number; taxPercent: number; isActive: boolean; quantityOnHand: number }) => ({
      id: m.id,
      code: m.code,
      name: m.name,
      genericName: m.genericName,
      form: m.form,
      strength: m.strength,
      unit: m.unit,
      priceMinor: m.priceMinor,
      taxPercent: m.taxPercent,
      isActive: m.isActive,
      quantityOnHand: m.quantityOnHand,
      ...masterSummary(m),
    });
    const byBarcode = await pricing.findMedicineByBarcode(ctx.user.hospitalId, code);
    if (byBarcode && byBarcode.branchId === ctx.user.branchId) {
      const batches = await pricing.stockBatchesOf(ctx.user.branchId, byBarcode.id);
      return { matches: [{ matchedBy: 'BARCODE' as const, medicine: medicineView(byBarcode), batches: batches.map(batchView) }] };
    }
    const byBatch = await pricing.batchesByNumber(ctx.user.branchId, code);
    if (byBatch.length === 0) throw notFound('Barcode or batch number');
    const grouped = new Map<string, typeof byBatch>();
    for (const b of byBatch) grouped.set(b.medicineId, [...(grouped.get(b.medicineId) ?? []), b]);
    return { matches: [...grouped.values()].map((rows) => ({ matchedBy: 'BATCH_NUMBER' as const, medicine: medicineView(rows[0]!.medicine), batches: rows.map(batchView) })) };
  },

  // ---- Label data for one batch (Code 128) ----

  async batchLabel(ctx: AuthedContext, batchId: string) {
    const b = await pricing.batchForLabel(ctx.user.branchId, batchId);
    if (!b) throw notFound('Batch');
    return {
      batchId: b.id,
      medicineName: b.medicine.name,
      strength: b.medicine.strength,
      form: b.medicine.form,
      batchNumber: b.batchNumber,
      expiryDate: day(b.expiryDate),
      mrpMinor: b.mrpMinor,
      // The pack's own barcode when the medicine has one, else the batch number (found again by the lookup).
      barcodeValue: b.medicine.barcode ?? b.batchNumber,
      barcodeFromMedicine: Boolean(b.medicine.barcode),
    };
  },

  // ---- Price lists ----

  async listPriceLists(ctx: AuthedContext, query: ListPriceListsQuery) {
    const { rows, total } = await pricing.listPriceLists(ctx.user.branchId, query);
    return toPage(rows.map(priceListView), total, query);
  },

  async getPriceList(ctx: AuthedContext, id: string) {
    const row = await pricing.findPriceList(ctx.user.branchId, id);
    if (!row) throw notFound('Price list');
    return priceListView(row);
  },

  async createPriceList(ctx: AuthedContext, input: CreatePriceListBody) {
    if (await pricing.findPriceListByName(ctx.user.branchId, input.name)) throw conflict(`A price list named '${input.name}' already exists.`);
    return prisma.$transaction(async (tx) => {
      const row = await pricing.createPriceList({ ...scope(ctx), ...stamp(ctx), ...input }, tx);
      await auditService.record(ctx, { action: 'create', entity: 'pharmacy_price_list', entityId: row.id, summary: `Added price list ${row.name} (${row.discountPercent}% off)` }, tx);
      return priceListView({ ...row, _count: { items: 0 } });
    });
  },

  async updatePriceList(ctx: AuthedContext, id: string, input: UpdatePriceListBody) {
    const before = await pricing.findPriceList(ctx.user.branchId, id);
    if (!before) throw notFound('Price list');
    assertVersion('price list', before, input.version);
    if (input.name && input.name !== before.name) {
      const clash = await pricing.findPriceListByName(ctx.user.branchId, input.name);
      if (clash && clash.id !== id) throw conflict(`A price list named '${input.name}' already exists.`);
    }
    return prisma.$transaction(async (tx) => {
      const { version, ...data } = input;
      if (!(await pricing.updatePriceList(id, { ...data, updatedBy: ctx.user.id }, version, tx))) throw staleRecord('price list');
      const after = (await pricing.findPriceList(ctx.user.branchId, id, tx))!;
      await auditService.record(ctx, { action: 'update', entity: 'pharmacy_price_list', entityId: id, summary: `Updated price list ${after.name}`, changes: diffChanges(before, after, ['name', 'kind', 'discountPercent', 'isActive']) }, tx);
      return priceListView(after);
    });
  },

  async deletePriceList(ctx: AuthedContext, id: string) {
    const before = await pricing.findPriceList(ctx.user.branchId, id);
    if (!before) throw notFound('Price list');
    await prisma.$transaction(async (tx) => {
      await pricing.softDeletePriceList(id, ctx.user.id, tx);
      await auditService.record(ctx, { action: 'delete', entity: 'pharmacy_price_list', entityId: id, summary: `Removed price list ${before.name}` }, tx);
    });
  },

  async listPriceListItems(ctx: AuthedContext, id: string, query: { page: number; pageSize: number; search?: string }) {
    if (!(await pricing.findPriceList(ctx.user.branchId, id))) throw notFound('Price list');
    const { rows, total, medicines } = await pricing.listPriceListItems(id, query);
    const data = rows.flatMap((r) => {
      const m = medicines.get(r.medicineId);
      return m ? [{ medicineId: r.medicineId, medicineCode: m.code, medicineName: m.name, generalPriceMinor: m.priceMinor, priceMinor: r.priceMinor, discountPercent: r.discountPercent }] : [];
    });
    return toPage(data, total, query);
  },

  async setPriceListItem(ctx: AuthedContext, id: string, medicineId: string, input: PriceListItemBody) {
    const list = await pricing.findPriceList(ctx.user.branchId, id);
    if (!list) throw notFound('Price list');
    const medicine = await repo.findMedicineById(ctx.user.branchId, medicineId);
    if (!medicine) throw notFound('Medicine');
    return prisma.$transaction(async (tx) => {
      const row = await pricing.upsertPriceListItem({ ...scope(ctx), priceListId: id, medicineId }, input, ctx.user.id, tx);
      await auditService.record(ctx, { action: 'update', entity: 'pharmacy_price_list', entityId: id, summary: `Set ${medicine.name} on price list ${list.name}` }, tx);
      return { medicineId, medicineCode: medicine.code, medicineName: medicine.name, generalPriceMinor: medicine.priceMinor, priceMinor: row.priceMinor, discountPercent: row.discountPercent };
    });
  },

  async removePriceListItem(ctx: AuthedContext, id: string, medicineId: string) {
    const list = await pricing.findPriceList(ctx.user.branchId, id);
    if (!list) throw notFound('Price list');
    await prisma.$transaction(async (tx) => {
      if (!(await pricing.deletePriceListItem(id, medicineId, tx))) throw notFound('Price list item');
      await auditService.record(ctx, { action: 'update', entity: 'pharmacy_price_list', entityId: id, summary: `Removed a medicine from price list ${list.name}` }, tx);
    });
  },

  // ---- Schemes ----

  async listSchemes(ctx: AuthedContext, query: ListSchemesQuery) {
    const { rows, total } = await pricing.listSchemes(ctx.user.branchId, query);
    const names = await pricing.medicineNames(ctx.user.branchId, rows.map((r) => r.medicineId));
    return toPage(rows.map((r) => schemeView(r, names.get(r.medicineId))), total, query);
  },

  async createScheme(ctx: AuthedContext, input: CreateSchemeBody) {
    const medicine = await repo.findMedicineById(ctx.user.branchId, input.medicineId);
    if (!medicine) throw notFound('Medicine');
    return prisma.$transaction(async (tx) => {
      const row = await pricing.createScheme({ ...scope(ctx), ...stamp(ctx), medicineId: input.medicineId, buyQty: input.buyQty, freeQty: input.freeQty, fromDate: dateOf(input.fromDate), toDate: input.toDate ? dateOf(input.toDate) : null, isActive: input.isActive }, tx);
      await auditService.record(ctx, { action: 'create', entity: 'pharmacy_scheme', entityId: row.id, summary: `Added scheme on ${medicine.name}: buy ${row.buyQty} get ${row.freeQty} free` }, tx);
      return schemeView(row, medicine);
    });
  },

  async updateScheme(ctx: AuthedContext, id: string, input: UpdateSchemeBody) {
    const before = await pricing.findScheme(ctx.user.branchId, id);
    if (!before) throw notFound('Scheme');
    assertVersion('scheme', before, input.version);
    const fromDate = input.fromDate ?? day(before.fromDate);
    const toDate = input.toDate === undefined ? (before.toDate ? day(before.toDate) : null) : input.toDate;
    if (toDate && toDate < fromDate) throw businessRule('SCHEME_DATES', 'The end date cannot be before the start date.');
    return prisma.$transaction(async (tx) => {
      const { version, ...rest } = input;
      const data = { ...(rest.buyQty !== undefined ? { buyQty: rest.buyQty } : {}), ...(rest.freeQty !== undefined ? { freeQty: rest.freeQty } : {}), ...(rest.isActive !== undefined ? { isActive: rest.isActive } : {}), fromDate: dateOf(fromDate), toDate: toDate ? dateOf(toDate) : null };
      if (!(await pricing.updateScheme(id, { ...data, updatedBy: ctx.user.id }, version, tx))) throw staleRecord('scheme');
      const after = (await pricing.findScheme(ctx.user.branchId, id, tx))!;
      const names = await pricing.medicineNames(ctx.user.branchId, [after.medicineId], tx);
      await auditService.record(ctx, { action: 'update', entity: 'pharmacy_scheme', entityId: id, summary: `Updated scheme on ${names.get(after.medicineId)?.name ?? 'a medicine'}`, changes: diffChanges(before, after, ['buyQty', 'freeQty', 'fromDate', 'toDate', 'isActive']) }, tx);
      return schemeView(after, names.get(after.medicineId));
    });
  },

  async deleteScheme(ctx: AuthedContext, id: string) {
    const before = await pricing.findScheme(ctx.user.branchId, id);
    if (!before) throw notFound('Scheme');
    await prisma.$transaction(async (tx) => {
      await pricing.softDeleteScheme(id, ctx.user.id, tx);
      await auditService.record(ctx, { action: 'delete', entity: 'pharmacy_scheme', entityId: id, summary: 'Removed a free-goods scheme' }, tx);
    });
  },

  // ---- CSV import of medicines ----

  importTemplate() {
    const sample = ['PCM500', 'Paracetamol 500 mg', 'Paracetamol', 'Analgesic', 'Tablet', '500 mg', 'strip', '25.50', '12', '30049099', '50', 'Acme Pharma', 'Parafix', 'Paracetamol 500 mg', '10', 'Strip of 10', '8901234567890', 'A-3', 'ROOM', 'Analgesic', 'E', '', 'yes'];
    return { filename: 'medicine-import-template', csv: `\uFEFF${IMPORT_COLUMNS.join(',')}\r\n${sample.map(csvEscape).join(',')}\r\n` };
  },

  // Checks each row (shape, duplicate code or barcode in the file and in the pharmacy) and, unless dryRun,
  // adds the valid rows in one transaction; a bad row never stops the good ones.
  async importMedicines(ctx: AuthedContext, input: ImportMedicinesBody) {
    let table: Record<string, unknown>[];
    if (input.rows) table = input.rows;
    else {
      const [header, ...body] = parseCsv(input.csv ?? '');
      if (!header) throw businessRule('EMPTY_IMPORT', 'The file has no rows.');
      const known = new Map(IMPORT_COLUMNS.map((c) => [c.toLowerCase(), c]));
      const keys = header.map((h) => known.get(h.trim().toLowerCase()) ?? null);
      if (!keys.includes('code') || !keys.includes('name')) throw businessRule('IMPORT_COLUMNS', `The first line must name the columns, including code and name. Download the template to see them: ${IMPORT_COLUMNS.join(', ')}.`);
      table = body.map((cells) => Object.fromEntries(keys.flatMap((k, i) => (k ? [[k, cells[i] ?? '']] : []))));
    }
    if (table.length === 0) throw businessRule('EMPTY_IMPORT', 'The file has no rows.');
    if (table.length > MAX_IMPORT_ROWS) throw businessRule('IMPORT_TOO_LARGE', `Import up to ${MAX_IMPORT_ROWS} medicines at a time.`);

    const parsed = table.map((raw, i) => {
      const result = createMedicineBody.safeParse(rowToMedicineInput(raw));
      return {
        row: i + 2,
        code: String(raw.code ?? '').trim(),
        name: String(raw.name ?? '').trim(),
        data: result.success ? result.data : null,
        errors: result.success ? [] : result.error.issues.map((e) => `${e.path.join('.') || 'row'}: ${e.message}`),
      };
    });
    const codes = parsed.flatMap((p) => (p.data ? [p.data.code] : []));
    const barcodes = parsed.flatMap((p) => (p.data?.barcode ? [p.data.barcode] : []));
    const [existingCodes, existingBarcodes] = await Promise.all([pricing.findMedicinesByCodes(ctx.user.branchId, codes), pricing.findMedicinesByBarcodes(ctx.user.hospitalId, barcodes)]);
    const takenCodes = new Set(existingCodes.map((m) => m.code));
    const takenBarcodes = new Set(existingBarcodes.map((m) => m.barcode));
    const seenCodes = new Set<string>();
    const seenBarcodes = new Set<string>();
    for (const p of parsed) {
      if (!p.data) continue;
      if (takenCodes.has(p.data.code)) p.errors.push(`code: '${p.data.code}' already exists in this pharmacy`);
      else if (seenCodes.has(p.data.code)) p.errors.push(`code: '${p.data.code}' appears twice in the file`);
      if (p.data.barcode) {
        if (takenBarcodes.has(p.data.barcode)) p.errors.push(`barcode: '${p.data.barcode}' already belongs to another medicine`);
        else if (seenBarcodes.has(p.data.barcode)) p.errors.push(`barcode: '${p.data.barcode}' appears twice in the file`);
      }
      if (p.errors.length === 0) {
        seenCodes.add(p.data.code);
        if (p.data.barcode) seenBarcodes.add(p.data.barcode);
      }
    }
    const good = parsed.filter((p) => p.data && p.errors.length === 0);
    if (!input.dryRun && good.length > 0) {
      await prisma.$transaction(async (tx) => {
        await pricing.createMedicines(good.map((p) => ({ ...scope(ctx), ...stamp(ctx), ...(p.data as CreateMedicineBody), quantityOnHand: 0 })), tx);
        await auditService.record(ctx, { action: 'create', entity: 'pharmacy_medicine', summary: `Imported ${good.length} medicines from a file (${parsed.length - good.length} rows refused)` }, tx);
      });
    }
    return {
      dryRun: input.dryRun,
      total: parsed.length,
      valid: good.length,
      created: input.dryRun ? 0 : good.length,
      failed: parsed.length - good.length,
      rows: parsed.map((p) => ({ row: p.row, code: p.code, name: p.name, status: p.errors.length === 0 ? ('OK' as const) : ('ERROR' as const), errors: p.errors })),
    };
  },
};



