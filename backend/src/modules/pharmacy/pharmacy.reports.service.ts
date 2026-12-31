// Pharmacy reports: one self-describing table per report (columns, rows, totals), built from
// aggregated queries, so the screen, the print view and the CSV export all share one shape.
import { auditService } from '../../audit/index.ts';
import { badRequest } from '../../common/errors.ts';
import { dayRangeIn } from '../../common/time-zone.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { usersService } from '../auth/index.ts';
import { inventoryService } from '../inventory/index.ts';
import { opdService } from '../opd/index.ts';
import { patientsService } from '../patients/index.ts';
import { staffService } from '../staff/index.ts';
import { addDays, dayOf, hospitalToday } from './pharmacy.shared.ts';
import { pharmacyReportsRepository as repo } from './pharmacy.reports.repository.ts';
import type { PharmacyReportKey, PharmacyReportQuery } from './pharmacy.reports.schemas.ts';

type Kind = 'text' | 'int' | 'money' | 'date' | 'percent';
type Cell = string | number | null | undefined;
type Row = Record<string, Cell>;
interface Column {
  key: string;
  label: string;
  kind: Kind;
}
interface Table {
  title: string;
  columns: Column[];
  rows: Row[];
  totals?: Row;
  notes?: string[];
}

const text = (key: string, label: string): Column => ({ key, label, kind: 'text' });
const int = (key: string, label: string): Column => ({ key, label, kind: 'int' });
const money = (key: string, label: string): Column => ({ key, label, kind: 'money' });
const date = (key: string, label: string): Column => ({ key, label, kind: 'date' });
const percent = (key: string, label: string): Column => ({ key, label, kind: 'percent' });

const sum = <T,>(rows: T[], pick: (r: T) => number) => rows.reduce((s, r) => s + pick(r), 0);
// Percent as a number with one decimal.
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);
const split = (tax: number) => ({ cgst: Math.floor(tax / 2), sgst: tax - Math.floor(tax / 2) });

async function patientNames(ctx: AuthedContext, ids: (string | null)[], summary: string) {
  const unique = [...new Set(ids.filter((x): x is string => Boolean(x)))];
  const briefs = await patientsService.briefs(ctx, unique);
  for (const patientId of unique) {
    await auditService.record(ctx, { action: 'read', entity: 'pharmacy_report', entityId: patientId, patientId, summary });
  }
  return briefs;
}

async function windowOf(ctx: AuthedContext, q: PharmacyReportQuery) {
  const { timezone, day } = await hospitalToday(ctx);
  const to = q.to ?? day;
  const from = q.from ?? dayOf(addDays(new Date(`${to}T00:00:00.000Z`), -29));
  return { timezone, today: day, from, to, window: { start: dayRangeIn(timezone, from).start, end: dayRangeIn(timezone, to).end } };
}

const builders: Record<PharmacyReportKey, (ctx: AuthedContext, q: PharmacyReportQuery, w: Awaited<ReturnType<typeof windowOf>>) => Promise<Table>> = {
  async 'stock-valuation'(ctx, q) {
    const branchId = ctx.user.branchId;
    if (q.by === 'batch') {
      const rows = await repo.stockByBatch(branchId, q.search);
      return {
        title: 'Stock valuation by batch',
        columns: [text('code', 'Code'), text('name', 'Medicine'), text('batch', 'Batch'), date('expiry', 'Expiry'), int('qty', 'Quantity'), money('unitCost', 'Cost each'), money('cost', 'Value at cost'), money('mrp', 'Value at MRP')],
        rows,
        totals: { name: 'Total', qty: sum(rows, (r) => r.qty), cost: sum(rows, (r) => r.cost), mrp: sum(rows, (r) => r.mrp) },
      };
    }
    const rows = (await repo.stockByMedicine(branchId, q.search)).map((r) => ({ ...r, name: r.strength ? `${r.name} ${r.strength}` : r.name, margin: r.mrp - r.cost }));
    return {
      title: 'Stock valuation by medicine',
      columns: [text('code', 'Code'), text('name', 'Medicine'), int('batches', 'Batches'), int('qty', 'Quantity'), money('cost', 'Value at cost'), money('mrp', 'Value at MRP'), money('margin', 'Margin at MRP')],
      rows,
      totals: { name: 'Total', batches: sum(rows, (r) => r.batches), qty: sum(rows, (r) => r.qty), cost: sum(rows, (r) => r.cost), mrp: sum(rows, (r) => r.mrp), margin: sum(rows, (r) => r.margin) },
    };
  },

  async movers(ctx, q, w) {
    const days = q.days ?? 90;
    const since = dayRangeIn(w.timezone, dayOf(addDays(new Date(`${w.today}T00:00:00.000Z`), -days))).start;
    const all = await repo.movers(ctx.user.branchId, since, w.timezone);
    const mode = q.mode ?? 'fast';
    const kept = mode === 'dead' ? all.filter((r) => r.sold === 0 && r.onHand > 0) : all.filter((r) => r.sold > 0);
    const rows = mode === 'slow' ? [...kept].sort((a, b) => a.sold - b.sold) : mode === 'dead' ? [...kept].sort((a, b) => b.cost - a.cost) : kept;
    const label = { fast: 'Fast moving', slow: 'Slow moving', dead: 'Dead stock' }[mode];
    return {
      title: `${label} medicines, last ${days} days`,
      columns: [text('code', 'Code'), text('name', 'Medicine'), int('onHand', 'On hand'), int('sold', `Sold in ${days} days`), date('lastSold', 'Last sale'), money('cost', 'Stock value at cost')],
      rows,
      totals: { name: 'Total', onHand: sum(rows, (r) => r.onHand), sold: sum(rows, (r) => r.sold), cost: sum(rows, (r) => r.cost) },
      notes: mode === 'dead' ? [`Medicines in stock with no sale in the last ${days} days.`] : undefined,
    };
  },

  async analysis(ctx, q, w) {
    const sold = await repo.salesValueByMedicine(ctx.user.branchId, w.window);
    const total = sum(sold, (r) => r.value);
    if (q.by === 'ved') {
      const names = { V: 'V: Vital', E: 'E: Essential', D: 'D: Desirable' } as Record<string, string>;
      const groups = new Map<string, { medicines: number; value: number }>();
      for (const r of sold) {
        const g = groups.get(r.ved ?? '-') ?? { medicines: 0, value: 0 };
        g.medicines += 1;
        g.value += r.value;
        groups.set(r.ved ?? '-', g);
      }
      const rows = ['V', 'E', 'D', '-'].filter((k) => groups.has(k)).map((k) => ({ class: names[k] ?? 'Not classified', medicines: groups.get(k)!.medicines, value: groups.get(k)!.value, share: pct(groups.get(k)!.value, total) }));
      return {
        title: 'VED analysis',
        columns: [text('class', 'Class'), int('medicines', 'Medicines sold'), money('value', 'Sales (before GST)'), percent('share', 'Share')],
        rows,
        totals: { class: 'Total', medicines: sum(rows, (r) => r.medicines), value: total, share: 100 },
        notes: ['Set the VED class of each medicine in the medicine master; unset ones show as Not classified.'],
      };
    }
    let running = 0;
    const rows = sold.map((r) => {
      running += r.value;
      const before = pct(running - r.value, total);
      return { code: r.code, name: r.name, qty: r.qty, value: r.value, share: pct(r.value, total), cumulative: pct(running, total), class: before < 70 ? 'A' : before < 90 ? 'B' : 'C' };
    });
    return {
      title: 'ABC analysis by sales value',
      columns: [text('code', 'Code'), text('name', 'Medicine'), int('qty', 'Quantity sold'), money('value', 'Sales (before GST)'), percent('share', 'Share'), percent('cumulative', 'Cumulative'), text('class', 'Class')],
      rows,
      totals: { name: 'Total', qty: sum(rows, (r) => r.qty), value: total, share: 100 },
      notes: ['A: the medicines that make the first 70% of sales. B: the next 20%. C: the last 10%.'],
    };
  },

  async 'sales-register'(ctx, q, w) {
    const sales = await repo.salesRegister(ctx.user.branchId, w.window, w.timezone, q.search);
    const visitIds = sales.map((s) => s.visitId).filter((x): x is string => Boolean(x));
    const doctorOf = visitIds.length > 0 ? await opdService.doctorsForVisits(ctx, visitIds) : new Map<string, string>();
    const doctors = await staffService.names(ctx, [...doctorOf.values()]);
    // Names for every row (the CSV and print need them); the read is audited for the rows shown.
    const shown = q.page === 0 ? sales : sales.slice((q.page - 1) * q.pageSize, q.page * q.pageSize);
    const briefs = await patientsService.briefs(ctx, sales.map((s) => s.patientId).filter((x): x is string => Boolean(x)));
    await patientNames(ctx, shown.map((s) => s.patientId), 'Viewed the pharmacy sales register');
    const rows = sales.map((s) => {
      const p = s.patientId ? briefs.get(s.patientId) : null;
      return { day: s.day, number: s.number, patient: p?.fullName ?? (s.patientId ? '' : 'Walk-in'), uhid: p?.mrn ?? null, doctor: s.visitId ? (doctors.get(doctorOf.get(s.visitId) ?? '') ?? null) : null, taxable: s.subtotal, ...split(s.tax), tax: s.tax, total: s.total };
    });
    return {
      title: 'Sales register',
      columns: [date('day', 'Date'), text('number', 'Invoice'), text('patient', 'Patient'), text('uhid', 'UHID'), text('doctor', 'Doctor'), money('taxable', 'Taxable'), money('cgst', 'CGST'), money('sgst', 'SGST'), money('total', 'Total')],
      rows,
      totals: { patient: 'Total', taxable: sum(rows, (r) => r.taxable as number), cgst: sum(rows, (r) => r.cgst), sgst: sum(rows, (r) => r.sgst), total: sum(rows, (r) => r.total as number) },
    };
  },

  async 'purchase-register'(ctx, q, w) {
    const purchases = await repo.purchaseRegister(ctx.user.branchId, w.window, w.timezone, q.search);
    const ids = [...new Set(purchases.map((p) => p.supplierId))];
    const found = await Promise.all(ids.map((id) => inventoryService.findSupplier(ctx.user.hospitalId, id)));
    const names = new Map(found.filter((s): s is NonNullable<typeof s> => Boolean(s)).map((s) => [s.id, s.name]));
    const rows = purchases.map((p) => ({ day: p.day, number: p.number, supplier: names.get(p.supplierId) ?? 'Supplier', invoice: p.invoiceNumber, invoiceDate: p.invoiceDate, lines: Number(p.lines), total: p.total }));
    return {
      title: 'Purchase register (GRN-wise)',
      columns: [date('day', 'Received'), text('number', 'GRN'), text('supplier', 'Supplier'), text('invoice', 'Supplier invoice'), date('invoiceDate', 'Invoice date'), int('lines', 'Lines'), money('total', 'Total')],
      rows,
      totals: { supplier: 'Total', lines: sum(rows, (r) => r.lines), total: sum(rows, (r) => r.total) },
      notes: ['GRN totals only. Input GST per purchase line needs the procurement step (step 4).'],
    };
  },

  async margin(ctx, q, w) {
    const by = q.by === 'day' || q.by === 'month' ? q.by : 'medicine';
    const rows = (await repo.margin(ctx.user.branchId, w.window, w.timezone, by)).map((r) => ({ ...r, margin: r.revenue - r.cost, marginPct: pct(r.revenue - r.cost, r.revenue) }));
    const revenue = sum(rows, (r) => r.revenue);
    const cost = sum(rows, (r) => r.cost);
    return {
      title: `Margin by ${by}`,
      columns: [text('label', by === 'medicine' ? 'Medicine' : by === 'day' ? 'Day' : 'Month'), int('qty', 'Quantity'), money('revenue', 'Sales (before GST)'), money('cost', 'Batch cost'), money('margin', 'Margin'), percent('marginPct', 'Margin %')],
      rows,
      totals: { label: 'Total', qty: sum(rows, (r) => r.qty), revenue, cost, margin: revenue - cost, marginPct: pct(revenue - cost, revenue) },
    };
  },

  async 'doctor-sales'(ctx, q, w) {
    const grouped = await repo.salesByVisit(ctx.user.branchId, w.window);
    const visitIds = grouped.map((g) => g.visitId).filter((x): x is string => Boolean(x));
    const doctorOf = visitIds.length > 0 ? await opdService.doctorsForVisits(ctx, visitIds) : new Map<string, string>();
    const names = await staffService.names(ctx, [...doctorOf.values()]);
    const by = new Map<string, { count: number; total: number }>();
    for (const g of grouped) {
      const doctorId = g.visitId ? doctorOf.get(g.visitId) : undefined;
      const key = doctorId ? (names.get(doctorId) ?? 'Doctor') : 'Counter sales (no prescriber)';
      const cur = by.get(key) ?? { count: 0, total: 0 };
      cur.count += g.count;
      cur.total += g.total;
      by.set(key, cur);
    }
    const rows = [...by.entries()].map(([doctor, v]) => ({ doctor, count: v.count, total: v.total })).sort((a, b) => b.total - a.total);
    return {
      title: 'Doctor-wise pharmacy sales',
      columns: [text('doctor', 'Doctor'), int('count', 'Sales'), money('total', 'Total with GST')],
      rows,
      totals: { doctor: 'Total', count: sum(rows, (r) => r.count), total: sum(rows, (r) => r.total) },
      notes: ['Sales made from a doctor\'s OPD prescription are credited to that doctor.'],
    };
  },

  async 'patient-ledger'(ctx, q, w) {
    if (!q.patientId) throw badRequest('Choose a patient for the ledger.');
    const [sales, returns, briefs] = await Promise.all([
      repo.patientSales(ctx.user.branchId, q.patientId, w.window),
      repo.patientReturns(ctx.user.branchId, q.patientId, w.window),
      patientsService.briefs(ctx, [q.patientId]),
    ]);
    await auditService.record(ctx, { action: 'read', entity: 'pharmacy_report', entityId: q.patientId, patientId: q.patientId, summary: 'Viewed the patient pharmacy ledger' });
    const entries = [
      ...sales.map((s) => ({ at: s.createdAt, type: 'Sale', number: s.saleNumber, amount: s.totalMinor })),
      ...returns.map((r) => ({ at: r.createdAt, type: 'Return', number: r.returnNumber, amount: -r.totalMinor })),
    ].sort((a, b) => a.at.getTime() - b.at.getTime());
    let running = 0;
    const rows = entries.map((e) => {
      running += e.amount;
      return { day: dayOf(e.at), type: e.type, number: e.number, amount: e.amount, running };
    });
    const p = briefs.get(q.patientId);
    return {
      title: `Pharmacy statement${p ? `: ${p.fullName} (${p.mrn})` : ''}`,
      columns: [date('day', 'Date'), text('type', 'Entry'), text('number', 'Number'), money('amount', 'Amount'), money('running', 'Running total')],
      rows,
      totals: { type: 'Net', amount: running },
    };
  },

  async 'gst-hsn'(ctx, q, w) {
    const rows = await gstRows(ctx, w.window, 'hsn');
    return {
      title: 'HSN-wise GST summary (net of returns)',
      columns: [text('hsn', 'HSN'), percent('rate', 'GST rate'), money('taxable', 'Taxable value'), money('cgst', 'CGST'), money('sgst', 'SGST'), money('tax', 'Total GST')],
      rows,
      totals: gstTotals(rows),
    };
  },

  async gstr1(ctx, q, w) {
    const rows = await gstRows(ctx, w.window, 'rate');
    return {
      title: 'GSTR-1 data sheet: outward supplies by rate',
      columns: [percent('rate', 'GST rate'), money('taxable', 'Taxable value'), money('cgst', 'CGST'), money('sgst', 'SGST'), money('tax', 'Total GST')],
      rows,
      totals: gstTotals(rows),
      notes: ['Sales are retail (unregistered recipients), so they go in the B2C summary. Net of returns in the period.'],
    };
  },

  async gstr3b(ctx, q, w) {
    const rows = await gstRows(ctx, w.window, 'rate');
    const t = gstTotals(rows);
    return {
      title: 'GSTR-3B data sheet',
      columns: [text('item', 'Section'), money('taxable', 'Taxable value'), money('cgst', 'CGST'), money('sgst', 'SGST')],
      rows: [
        { item: '3.1(a) Outward taxable supplies', taxable: t.taxable as number, cgst: t.cgst as number, sgst: t.sgst as number },
        { item: '4(A) Input tax credit (purchases): needs step 4', taxable: null, cgst: null, sgst: null },
      ],
      notes: ['Purchase input tax is not stored on GRNs yet, so only outward supplies are shown.'],
    };
  },

  async scheduled(ctx, q, w) {
    const entries = await repo.scheduledMovements(ctx.user.branchId, w.window, q.schedule);
    const briefs = await patientNames(ctx, entries.map((e) => e.patientId), 'Viewed the scheduled drugs report');
    const rows = entries.map((e) => {
      const p = e.patientId ? briefs.get(e.patientId) : null;
      return {
        day: dayOf(e.createdAt),
        schedule: e.schedule,
        medicine: e.medicine.strength ? `${e.medicine.name} ${e.medicine.strength}` : e.medicine.name,
        batch: e.batch.batchNumber,
        reference: e.referenceNumber,
        qty: e.quantity,
        patient: p ? `${p.fullName} (${p.mrn})` : null,
        prescriber: e.prescriberName,
        registration: e.prescriberRegistrationNumber,
      };
    });
    return {
      title: q.schedule ? `Schedule ${q.schedule} drugs report` : 'Schedule H, H1, X and NDPS drugs report',
      columns: [date('day', 'Date'), text('schedule', 'Schedule'), text('medicine', 'Medicine'), text('batch', 'Batch'), text('reference', 'Invoice'), int('qty', 'Quantity'), text('patient', 'Patient'), text('prescriber', 'Prescriber'), text('registration', 'Registration no.')],
      rows,
      notes: ['Quantities are signed: sales and dispenses are negative, returns positive.'],
    };
  },

  async 'day-end'(ctx, q, w) {
    const [sales, returns] = await Promise.all([repo.salesByCashier(ctx.user.branchId, w.window, w.timezone), repo.returnsByCashier(ctx.user.branchId, w.window, w.timezone)]);
    const names = await usersService.names(ctx, [...sales, ...returns].map((r) => r.userId));
    const keyOf = (r: { day: string; userId: string | null }) => `${r.day}|${r.userId ?? ''}`;
    const map = new Map<string, { day: string; cashier: string; salesCount: number; salesTotal: number; returnsCount: number; returnsTotal: number }>();
    const slot = (r: { day: string; userId: string | null }) => {
      const k = keyOf(r);
      if (!map.has(k)) map.set(k, { day: r.day, cashier: r.userId ? (names.get(r.userId) ?? 'Staff') : 'System', salesCount: 0, salesTotal: 0, returnsCount: 0, returnsTotal: 0 });
      return map.get(k)!;
    };
    for (const r of sales) Object.assign(slot(r), { salesCount: r.count, salesTotal: r.total });
    for (const r of returns) Object.assign(slot(r), { returnsCount: r.count, returnsTotal: r.total });
    const rows = [...map.values()].sort((a, b) => a.day.localeCompare(b.day) || a.cashier.localeCompare(b.cashier)).map((r) => ({ ...r, net: r.salesTotal - r.returnsTotal }));
    return {
      title: 'Day-end and shift collection',
      columns: [date('day', 'Date'), text('cashier', 'Cashier'), int('salesCount', 'Sales'), money('salesTotal', 'Sales total'), int('returnsCount', 'Returns'), money('returnsTotal', 'Refunds'), money('net', 'Net')],
      rows,
      totals: { cashier: 'Total', salesCount: sum(rows, (r) => r.salesCount), salesTotal: sum(rows, (r) => r.salesTotal), returnsCount: sum(rows, (r) => r.returnsCount), returnsTotal: sum(rows, (r) => r.returnsTotal), net: sum(rows, (r) => r.net) },
      notes: ['Totals only: sales do not record the payment mode yet.'],
    };
  },

  async 'expiry-list'(ctx, q, w) {
    const days = q.days ?? 90;
    const until = dayOf(addDays(new Date(`${w.today}T00:00:00.000Z`), days));
    const list = await repo.expiryList(ctx.user.branchId, until, q.search);
    const todayMs = new Date(`${w.today}T00:00:00.000Z`).getTime();
    const rows = list.map((r) => {
      const left = Math.round((new Date(`${r.expiry}T00:00:00.000Z`).getTime() - todayMs) / 86_400_000);
      return { code: r.code, name: r.name, batch: r.batch, expiry: r.expiry, status: left < 0 ? 'Expired' : `In ${left} days`, qty: r.qty, cost: r.qty * r.unitCost, mrp: r.qty * r.unitMrp };
    });
    return {
      title: `Expired and expiring within ${days} days`,
      columns: [text('code', 'Code'), text('name', 'Medicine'), text('batch', 'Batch'), date('expiry', 'Expiry'), text('status', 'Status'), int('qty', 'Quantity'), money('cost', 'Value at cost'), money('mrp', 'Value at MRP')],
      rows,
      totals: { name: 'Total', qty: sum(rows, (r) => r.qty), cost: sum(rows, (r) => r.cost), mrp: sum(rows, (r) => r.mrp) },
    };
  },

  async 'stock-statement'(ctx, q) {
    const rows = (await repo.stockStatement(ctx.user.branchId, q.search)).map((r) => ({ ...r, name: r.strength ? `${r.name} ${r.strength}` : r.name, status: r.onHand <= 0 ? 'Out of stock' : r.onHand <= r.reorder ? 'Reorder' : 'In stock' }));
    return {
      title: 'Stock statement',
      columns: [text('code', 'Code'), text('name', 'Medicine'), text('unit', 'Unit'), int('onHand', 'On hand'), int('reorder', 'Reorder level'), text('status', 'Status'), money('cost', 'Value at cost')],
      rows,
      totals: { name: 'Total', onHand: sum(rows, (r) => r.onHand), cost: sum(rows, (r) => r.cost) },
    };
  },

  async 'price-list'(ctx, q) {
    const list = await repo.priceList(ctx.user.branchId, q.search);
    const rows = list.map((m) => ({ code: m.code, name: m.strength ? `${m.name} ${m.strength}` : m.name, form: m.form, unit: m.unit, hsn: m.hsnCode, price: m.priceMinor, rate: m.taxPercent, schedule: m.schedule }));
    return {
      title: 'Price list',
      columns: [text('code', 'Code'), text('name', 'Medicine'), text('form', 'Form'), text('unit', 'Unit'), text('hsn', 'HSN'), percent('rate', 'GST rate'), money('price', 'Price (before GST)'), text('schedule', 'Schedule')],
      rows,
    };
  },
};

async function gstRows(ctx: AuthedContext, window: { start: Date; end: Date }, by: 'hsn' | 'rate') {
  const { sales, returns } = await repo.gstLines(ctx.user.branchId, window);
  const map = new Map<string, { hsn: string; rate: number; taxable: number; tax: number }>();
  const slot = (hsn: string, rate: number) => {
    const key = by === 'hsn' ? `${hsn}|${rate}` : String(rate);
    if (!map.has(key)) map.set(key, { hsn: by === 'hsn' ? hsn || 'Not set' : '', rate, taxable: 0, tax: 0 });
    return map.get(key)!;
  };
  for (const s of sales) {
    const g = slot(s.hsn, s.rate);
    g.taxable += s.taxable;
    g.tax += s.tax;
  }
  for (const r of returns) {
    const taxable = Math.round((r.gross * 100) / (100 + r.rate));
    const g = slot(r.hsn, r.rate);
    g.taxable -= taxable;
    g.tax -= r.gross - taxable;
  }
  return [...map.values()].sort((a, b) => a.hsn.localeCompare(b.hsn) || a.rate - b.rate).map((g) => ({ ...g, ...split(g.tax) }));
}

const gstTotals = (rows: { taxable: number; cgst: number; sgst: number; tax: number }[]): Row => ({
  hsn: 'Total',
  taxable: sum(rows, (r) => r.taxable),
  cgst: sum(rows, (r) => r.cgst),
  sgst: sum(rows, (r) => r.sgst),
  tax: sum(rows, (r) => r.tax),
});

const csvCell = (v: Cell, kind: Kind) => {
  if (v === null || v === undefined) return '';
  const s = kind === 'money' && typeof v === 'number' ? (v / 100).toFixed(2) : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const pharmacyReportsService = {
  async pharmacyReport(ctx: AuthedContext, key: PharmacyReportKey, q: PharmacyReportQuery) {
    const w = await windowOf(ctx, q);
    const table = await builders[key](ctx, q, w);
    const start = (q.page - 1) * q.pageSize;
    return {
      key,
      title: table.title,
      from: w.from,
      to: w.to,
      columns: table.columns,
      data: table.rows.slice(start, start + q.pageSize),
      totals: table.totals ?? null,
      notes: table.notes ?? [],
      meta: { page: q.page, pageSize: q.pageSize, total: table.rows.length },
    };
  },

  // The whole report as CSV (money in rupees), with a byte-order mark so Excel reads it as UTF-8.
  async pharmacyReportCsv(ctx: AuthedContext, key: PharmacyReportKey, q: PharmacyReportQuery) {
    const w = await windowOf(ctx, q);
    const table = await builders[key](ctx, { ...q, page: 0 } as PharmacyReportQuery, w);
    const lines = [
      table.columns.map((c) => csvCell(c.label, 'text')).join(','),
      ...table.rows.map((r) => table.columns.map((c) => csvCell(r[c.key] ?? null, c.kind)).join(',')),
      ...(table.totals ? [table.columns.map((c) => csvCell(table.totals![c.key] ?? null, c.kind)).join(',')] : []),
    ];
    return { filename: `pharmacy-${key}-${w.from}-to-${w.to}`, csv: `\uFEFF${lines.join('\r\n')}\r\n` };
  },
};
