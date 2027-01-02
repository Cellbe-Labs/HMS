// Reports: read-only aggregates over other modules' data. Reports owns no tables; every number
// comes from a read method exported by the owning module (billing, opd, ipd, beds, pharmacy).
// Days are the hospital's local days. Only pending dues names patients, and each one shown is
// written to the audit log.
import { auditService } from '../../audit/index.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { dayRangeIn, todayIn } from '../../common/time-zone.ts';
import { bedsService } from '../beds/index.ts';
import { emergencyService } from '../emergency/index.ts';
import { billingService } from '../billing/index.ts';
import { ipdService } from '../ipd/index.ts';
import { inventoryService } from '../inventory/index.ts';
import { opdService } from '../opd/index.ts';
import { patientsService } from '../patients/index.ts';
import { pharmacyService } from '../pharmacy/index.ts';
import { settingsService } from '../settings/index.ts';
import { usersService } from '../auth/index.ts';
import { sysadminService } from '../sysadmin/index.ts';
import { staffService } from '../staff/index.ts';
import type { DailySummaryQuery, DischargesUnpaidQuery, DraftBillsQuery, PendingDuesExportQuery, PendingDuesQuery, RangeQuery } from './reports.schemas.ts';

const NO_DEPARTMENT = 'No department';
const NO_DOCTOR = 'No doctor';
export const DUES_EXPORT_LIMIT = 5000;
const DISCHARGE_SCAN_LIMIT = 2000;
const DAY_MS = 86_400_000;

async function timezoneOf(ctx: AuthedContext) {
  return (await settingsService.getHospitalSummary(ctx.user.hospitalId)).timezone;
}

// [start of `from`, end of `to`) in the hospital's time zone.
function rangeIn(timezone: string, from: string, to: string) {
  return { start: dayRangeIn(timezone, from).start, end: dayRangeIn(timezone, to).end };
}

// Occupied of total as a percentage with one decimal.
export function percent(part: number, total: number) {
  return total > 0 ? Math.round((part / total) * 1000) / 10 : 0;
}

type Group = { id: string | null; totalMinor: number; bills: Set<string> };

function addTo(groups: Map<string, Group>, id: string | null, billId: string, totalMinor: number) {
  const key = id ?? '';
  const group = groups.get(key) ?? { id, totalMinor: 0, bills: new Set<string>() };
  group.totalMinor += totalMinor;
  group.bills.add(billId);
  groups.set(key, group);
}

const byTotal = <T extends { totalMinor: number; name: string }>(a: T, b: T) => b.totalMinor - a.totalMinor || a.name.localeCompare(b.name);

function bedCounts(rows: { status: string; count: number }[]) {
  const count = (status: string) => rows.filter((r) => r.status === status).reduce((sum, r) => sum + r.count, 0);
  const totalBeds = rows.reduce((sum, r) => sum + r.count, 0);
  const occupiedBeds = count('OCCUPIED');
  return {
    totalBeds,
    occupiedBeds,
    freeBeds: count('FREE'),
    reservedBeds: count('RESERVED'),
    cleaningBeds: count('CLEANING'),
    occupancyPercent: percent(occupiedBeds, totalBeds),
  };
}

async function auditDues(ctx: AuthedContext, rows: { patient: { id: string; fullName: string; mrn: string } }[], how: string) {
  const patients = new Map(rows.map((r) => [r.patient.id, r.patient]));
  await auditService.recordMany(
    ctx,
    [...patients.values()].map((p) => ({ action: 'read', entity: 'report', entityId: 'pending-dues', patientId: p.id, summary: `${how} pending dues of ${p.fullName} (${p.mrn})` })),
  );
}

export const reportsService = {
  // OPD visits, admissions, discharges and money collected on one day.
  async dailySummary(ctx: AuthedContext, query: DailySummaryQuery) {
    const timezone = await timezoneOf(ctx);
    const date = query.date ?? todayIn(timezone);
    const range = dayRangeIn(timezone, date);
    const [opd, ipd, collections] = await Promise.all([
      opdService.visitCounts(ctx, range),
      ipdService.countMovements(ctx, range),
      billingService.collections(ctx, date),
    ]);
    return { date, opdVisits: opd.visits, opdCompleted: opd.completed, admissions: ipd.admissions, discharges: ipd.discharges, collections };
  },

  // Revenue of bills finalised in the range, by department, doctor and service.
  async revenue(ctx: AuthedContext, query: RangeQuery) {
    const timezone = await timezoneOf(ctx);
    const lines = await billingService.revenueLines(ctx, rangeIn(timezone, query.from, query.to));
    const billIds = [...new Set(lines.map((l) => l.billId))];
    const serviceIds = lines.flatMap((l) => (l.serviceId ? [l.serviceId] : []));
    const [opdDoctors, admissionRows, serviceDepartments] = await Promise.all([
      opdService.doctorsForBills(ctx, billIds),
      ipdService.billLinks(ctx, billIds),
      settingsService.serviceDepartments(ctx, serviceIds),
    ]);
    const admissions = new Map(admissionRows.flatMap((a) => (a.billId ? [[a.billId, { doctorId: a.admittingDoctorId, departmentId: a.departmentId }] as const] : [])));
    const doctorOf = (billId: string) => opdDoctors.get(billId) ?? admissions.get(billId)?.doctorId ?? null;
    const doctors = await staffService.namesWithDepartment(ctx, billIds.flatMap((id) => doctorOf(id) ?? []));

    const departments = new Map<string, Group>();
    const doctorGroups = new Map<string, Group>();
    const services = new Map<string, { serviceId: string | null; code: string; name: string; category: string; quantity: number; totalMinor: number }>();
    let totalMinor = 0;
    for (const line of lines) {
      const doctorId = doctorOf(line.billId);
      // The service's own department first; a doctor fee or bed charge has none, so it goes to
      // the admission's department, then the doctor's.
      const departmentId =
        (line.serviceId ? serviceDepartments.get(line.serviceId) : null) ??
        admissions.get(line.billId)?.departmentId ??
        (doctorId ? doctors.get(doctorId)?.departmentId : null) ??
        null;
      addTo(departments, departmentId, line.billId, line.totalMinor);
      addTo(doctorGroups, doctorId, line.billId, line.totalMinor);
      const key = line.serviceId ?? `${line.code}\u0000${line.name}`;
      const service = services.get(key) ?? { serviceId: line.serviceId, code: line.code, name: line.name, category: line.category, quantity: 0, totalMinor: 0 };
      service.quantity += line.quantity;
      service.totalMinor += line.totalMinor;
      services.set(key, service);
      totalMinor += line.totalMinor;
    }

    const departmentNames = await settingsService.departmentNames(ctx, [...departments.values()].flatMap((g) => g.id ?? []));
    const toRow = (g: Group, name: string) => ({ id: g.id, name, billCount: g.bills.size, totalMinor: g.totalMinor });
    return {
      from: query.from,
      to: query.to,
      billCount: billIds.length,
      totalMinor,
      byDepartment: [...departments.values()].map((g) => toRow(g, g.id ? (departmentNames.get(g.id) ?? 'Unknown department') : NO_DEPARTMENT)).sort(byTotal),
      byDoctor: [...doctorGroups.values()].map((g) => toRow(g, g.id ? (doctors.get(g.id)?.name ?? 'Unknown doctor') : NO_DOCTOR)).sort(byTotal),
      byService: [...services.values()].sort(byTotal),
    };
  },

  // Active beds right now, overall and by ward.
  async bedOccupancy(ctx: AuthedContext) {
    const rows = await bedsService.occupancyCounts(ctx);
    const wards = new Map<string, { wardId: string; wardName: string; rows: typeof rows }>();
    for (const row of rows) {
      const ward = wards.get(row.wardId) ?? { wardId: row.wardId, wardName: row.wardName, rows: [] };
      ward.rows.push(row);
      wards.set(row.wardId, ward);
    }
    return {
      at: new Date(),
      ...bedCounts(rows),
      byWard: [...wards.values()].map((w) => ({ wardId: w.wardId, wardName: w.wardName, ...bedCounts(w.rows) })).sort((a, b) => a.wardName.localeCompare(b.wardName)),
    };
  },

  // Pharmacy sales and returns in the range, and the value of stock now.
  async pharmacy(ctx: AuthedContext, query: RangeQuery) {
    const timezone = await timezoneOf(ctx);
    const [sales, stock] = await Promise.all([
      pharmacyService.salesSummary(ctx, rangeIn(timezone, query.from, query.to)),
      pharmacyService.stockValue(ctx, todayIn(timezone)),
    ]);
    return { from: query.from, to: query.to, ...sales, stock };
  },

  // Final bills with money still due, with the patient. Every patient shown is audited.
  async pendingDues(ctx: AuthedContext, query: PendingDuesQuery) {
    const result = await this.dues(ctx, query);
    await auditDues(ctx, result.data, 'Viewed');
    return result;
  },

  // Every pending due (up to DUES_EXPORT_LIMIT, largest first), for the Excel export.
  async pendingDuesForExport(ctx: AuthedContext, query: PendingDuesExportQuery) {
    const result = await this.dues(ctx, { ...query, page: 1, pageSize: DUES_EXPORT_LIMIT, sort: undefined });
    await auditDues(ctx, result.data, 'Exported');
    return result;
  },

  // Money taken in the range by the user who recorded it, with a split by payment mode (shift handover).
  async collectionByUser(ctx: AuthedContext, query: RangeQuery) {
    const timezone = await timezoneOf(ctx);
    const users = await billingService.collectionByUser(ctx, rangeIn(timezone, query.from, query.to));
    return {
      from: query.from,
      to: query.to,
      receivedMinor: users.reduce((sum, u) => sum + u.receivedMinor, 0),
      refundedMinor: users.reduce((sum, u) => sum + u.refundedMinor, 0),
      netMinor: users.reduce((sum, u) => sum + u.netMinor, 0),
      byUser: users,
    };
  },

  // Discharged in the range whose bill still has a balance. Balance is read per bill, so the page
  // is cut after filtering; at most DISCHARGE_SCAN_LIMIT discharges of the range are looked at.
  async dischargesUnpaid(ctx: AuthedContext, query: DischargesUnpaidQuery) {
    const timezone = await timezoneOf(ctx);
    const admissions = await ipdService.dischargedWithBill(ctx, rangeIn(timezone, query.from, query.to), DISCHARGE_SCAN_LIMIT);
    const balances = await billingService.balancesOf(ctx, admissions.flatMap((a) => (a.billId ? [a.billId] : [])));
    const owing = admissions.flatMap((a) => {
      const bill = a.billId ? balances.get(a.billId) : undefined;
      return bill && a.dischargedAt ? [{ a, bill }] : [];
    });
    const pageRows = owing.slice((query.page - 1) * query.pageSize, query.page * query.pageSize);
    const patients = await patientsService.briefs(ctx, pageRows.map((r) => r.a.patientId));
    const data = pageRows.map(({ a, bill }) => ({
      admissionId: a.id,
      admissionNumber: a.admissionNumber,
      billId: a.billId as string,
      billNumber: bill.billNumber,
      patient: patients.get(a.patientId) ?? { id: a.patientId, mrn: '', fullName: 'Unknown patient' },
      dischargedAt: a.dischargedAt as Date,
      totalMinor: bill.totalMinor,
      paidMinor: bill.paidMinor,
      dueMinor: bill.dueMinor,
    }));
    await auditService.recordMany(
      ctx,
      data.map((d) => ({ action: 'read' as const, entity: 'report', entityId: 'discharges-unpaid', patientId: d.patient.id, summary: `Viewed discharge with unpaid bill of ${d.patient.fullName} (${d.patient.mrn})` })),
    );
    return {
      data,
      meta: { page: query.page, pageSize: query.pageSize, total: owing.length },
      summary: { billCount: owing.length, dueMinor: owing.reduce((sum, r) => sum + r.bill.dueMinor, 0) },
    };
  },

  // Draft bills, oldest first, with how many days each has been open.
  async draftBills(ctx: AuthedContext, query: DraftBillsQuery) {
    const { rows, total, totalMinor } = await billingService.draftBills(ctx, query);
    const now = Date.now();
    const data = rows.map((r) => ({ ...r, daysOpen: Math.max(0, Math.floor((now - r.createdAt.getTime()) / DAY_MS)) }));
    await auditService.recordMany(
      ctx,
      data.filter((d) => d.patient.id).map((d) => ({ action: 'read' as const, entity: 'report', entityId: 'draft-bills', patientId: d.patient.id, summary: `Viewed draft bill of ${d.patient.fullName} (${d.patient.mrn})` })),
    );
    return { data, meta: { page: query.page, pageSize: query.pageSize, total }, summary: { billCount: total, totalMinor } };
  },

  async dues(ctx: AuthedContext, query: PendingDuesQuery) {
    const timezone = query.from || query.to ? await timezoneOf(ctx) : null;
    const finalised = timezone
      ? { start: query.from ? dayRangeIn(timezone, query.from).start : undefined, end: query.to ? dayRangeIn(timezone, query.to).end : undefined }
      : {};
    const { rows, total, dueMinor } = await billingService.pendingDues(ctx, query, finalised);
    const now = Date.now();
    return {
      data: rows.map((r) => ({ ...r, daysOutstanding: Math.max(0, Math.floor((now - r.finalisedAt.getTime()) / DAY_MS)) })),
      meta: { page: query.page, pageSize: query.pageSize, total },
      summary: { billCount: total, dueMinor },
    };
  },
};

// ---- Dashboard summary ---------------------------------------------------------------------

const ONE = { page: 1, pageSize: 1 } as const;
const has = (ctx: AuthedContext, ...permissions: string[]) => permissions.some((p) => ctx.user.permissions.has(p));
const AGE_YEAR_MS = 365.25 * DAY_MS;

export interface DashboardSummaryResponse {
  patients?: { total: number };
  staff?: { activeTotal: number };
  inventory?: { lowStockCount: number };
  users?: { activeTotal: number };
  // Today in the hospital's time zone.
  today?: { visits?: number; admissions?: number; collectedMinor?: number };
  unpaidBills?: { count: number; dueMinor: number };
  backup?: { lastSuccessfulAt: Date | null; stale: boolean };
  recentPatients?: { id: string; mrn: string; fullName: string; sex: string; ageYears: number; createdAt: Date }[];
}

// The staff home's numbers in one call. Each section follows the rule of the card it feeds and is
// left out when the caller may not see it. Counts come from the owning modules' list services.
export const dashboardService = {
  async summary(ctx: AuthedContext): Promise<DashboardSummaryResponse> {
    const patients = has(ctx, 'patients.read') && has(ctx, 'reports.read', 'mis.read');
    const staff = has(ctx, 'staff.read') && has(ctx, 'staff.manage', 'reports.read', 'mis.read');
    const inventory = has(ctx, 'inventory.read') && has(ctx, 'inventory.purchases.create', 'inventory.po.approve');
    const users = has(ctx, 'users.read');
    const recent = has(ctx, 'patients.read') && has(ctx, 'patients.create');
    const now = Date.now();
    const visits = has(ctx, 'opd.visits.list', 'reports.read');
    const admissions = has(ctx, 'ipd.read', 'ipd.list.read', 'reports.read');
    const collected = has(ctx, 'billing.read', 'reports.read');
    const unpaid = has(ctx, 'billing.read', 'reports.dues');
    const backup = has(ctx, 'sysadmin.read');
    // Things waiting on someone now, for the roles that act on them.
    const money = has(ctx, 'billing.read');
    const beds = has(ctx, 'ipd.read', 'ipd.list.read');
    const emergency = has(ctx, 'emergency.read');
    const [toCollect, admitted, er] = await Promise.all([
      money ? billingService.toCollect(ctx, { page: 1, pageSize: 1 }) : null,
      beds ? ipdService.admissionsSummary(ctx) : null,
      emergency ? emergencyService.summary(ctx) : null,
    ]);
    const anyToday = visits || admissions || collected;
    const timezone = anyToday ? await timezoneOf(ctx) : null;
    const date = timezone ? todayIn(timezone) : '';
    const range = timezone ? dayRangeIn(timezone, date) : null;
    const [opdCount, ipdCount, collections, unpaidTotals, backupState] = await Promise.all([
      visits && range ? opdService.visitCounts(ctx, range) : null,
      admissions && range ? ipdService.countMovements(ctx, range) : null,
      collected ? billingService.collections(ctx, date) : null,
      unpaid ? billingService.unpaidTotals(ctx) : null,
      backup ? sysadminService.backupState(ctx) : null,
    ]);
    const [patientPage, staffPage, lowStock, userPage, recentPage] = await Promise.all([
      patients ? patientsService.search(ctx, { ...ONE } as Parameters<typeof patientsService.search>[1]) : null,
      staff ? staffService.list(ctx, { ...ONE, isActive: true } as Parameters<typeof staffService.list>[1]) : null,
      inventory ? inventoryService.listItems(ctx, { ...ONE, isActive: true, lowStock: true } as Parameters<typeof inventoryService.listItems>[1]) : null,
      users ? usersService.list(ctx, { ...ONE, isActive: true } as Parameters<typeof usersService.list>[1]) : null,
      recent ? patientsService.search(ctx, { page: 1, pageSize: 5, sort: { field: 'createdAt', direction: 'desc' } } as Parameters<typeof patientsService.search>[1]) : null,
    ]);
    const today = { ...(opdCount ? { visits: opdCount.visits } : {}), ...(ipdCount ? { admissions: ipdCount.admissions } : {}), ...(collections ? { collectedMinor: collections.netMinor } : {}) };
    return {
      ...(patientPage ? { patients: { total: patientPage.meta.total } } : {}),
      ...(staffPage ? { staff: { activeTotal: staffPage.meta.total } } : {}),
      ...(lowStock ? { inventory: { lowStockCount: lowStock.meta.total } } : {}),
      ...(userPage ? { users: { activeTotal: userPage.meta.total } } : {}),
      ...(Object.keys(today).length > 0 ? { today } : {}),
      ...(unpaidTotals ? { unpaidBills: unpaidTotals } : {}),
      ...(toCollect ? { toCollect: { patients: toCollect.meta.total, dueMinor: toCollect.summary.dueMinor } } : {}),
      ...(admitted ? { admittedNow: admitted.data.admitted } : {}),
      ...(er ? { emergency: { waiting: er.data.waiting, overdue: er.data.overdue } } : {}),
      ...(backupState ? { backup: backupState } : {}),
      ...(recentPage
        ? {
            recentPatients: recentPage.data.map((p) => ({
              id: p.id,
              mrn: p.mrn,
              fullName: p.fullName,
              sex: p.gender,
              ageYears: Math.max(0, Math.floor((now - new Date(p.dateOfBirth).getTime()) / AGE_YEAR_MS)),
              createdAt: p.createdAt,
            })),
          }
        : {}),
    };
  },
};
