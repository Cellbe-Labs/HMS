import { auditService, diffChanges } from '../../audit/index.ts';
import { businessRule, notFound } from '../../common/errors.ts';
import { assertVersion, staleRecord } from '../../common/optimistic-lock.ts';
import { toPage } from '../../common/pagination.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { prisma, type Db } from '../../database/client.ts';
import type { PantryItem } from '../../database/generated/client.ts';
import { usersService } from '../auth/index.ts';
import { billingService } from '../billing/index.ts';
import { ipdService } from '../ipd/index.ts';
import { patientsService } from '../patients/index.ts';
import { settingsService } from '../settings/index.ts';
import { dietRepository as repo, type OrderWithType, type PantryOrderWithLines } from './diet.repository.ts';
import type {
  CancelPantryOrderInput,
  CreatePantryItemInput,
  CreatePantryOrderInput,
  ListPantryItemsQuery,
  ListPantryOrdersQuery,
  PantryDietTag,
  UpdatePantryItemInput,
} from './diet.schemas.ts';

// Pantry: food and other items ordered to an admitted patient's bed. Placing an order copies the
// menu's name, price and tax onto its lines; delivering it charges those lines to the stay's
// running bill in the same transaction. Orders are never deleted: they are cancelled with a reason.

const stamp = (ctx: AuthedContext) => ({ createdBy: ctx.user.id, updatedBy: ctx.user.id });
const scope = (ctx: AuthedContext) => ({ hospitalId: ctx.user.hospitalId, branchId: ctx.user.branchId });
const rupees = (minor: number) => `Rs ${(minor / 100).toFixed(2)}`;

// ---- Diet rules ----------------------------------------------------------------------------------

export interface DietNeeds {
  dietName: string;
  nilByMouth: boolean;
  // Tags a patient food or drink must carry to suit the diet.
  needs: PantryDietTag[];
}

// What the patient's diet order in force asks of pantry food. The diet order stores a diet type
// name, a texture, free-text restrictions and the meals (none means nil by mouth), so the rules
// read those: "Diabetic" or "no sugar" needs SUGAR_FREE, "Renal" or "low salt" needs LOW_SALT ...
export function dietNeeds(order: Pick<OrderWithType, 'meals' | 'texture' | 'restrictions'> & { dietType: { name: string } }): DietNeeds {
  const text = `${order.dietType.name} ${order.restrictions ?? ''}`.toLowerCase();
  const nilByMouth = order.meals.length === 0 || /\b(nbm|npo)\b|nil by mouth|nothing by mouth/.test(text);
  const needs = new Set<PantryDietTag>();
  if (/diabet|sugar.?free|no (added )?sugar|low sugar/.test(text)) needs.add('SUGAR_FREE');
  if (/renal|cardiac|low.?salt|no salt|salt.?restrict/.test(text)) needs.add('LOW_SALT');
  if (/low.?fat/.test(text)) needs.add('LOW_FAT');
  if (order.texture === 'LIQUID' || /liquid/.test(text)) needs.add('LIQUID');
  else if (order.texture !== 'NORMAL' || /soft/.test(text)) needs.add('SOFT');
  return { dietName: order.dietType.name, nilByMouth, needs: [...needs] };
}

const eatenByPatient = (category: string) => category === 'FOOD' || category === 'BEVERAGE';

// The diet tags a patient food or drink is missing. Drinks count as soft and liquid.
export function missingTags(item: Pick<PantryItem, 'category' | 'dietTags'>, needs: PantryDietTag[]): PantryDietTag[] {
  if (!eatenByPatient(item.category)) return [];
  const has = new Set(item.dietTags);
  if (item.category === 'BEVERAGE') has.add('SOFT').add('LIQUID');
  if (has.has('LIQUID')) has.add('SOFT');
  return needs.filter((n) => !has.has(n));
}

function inForce(order: OrderWithType | null, now: Date) {
  if (!order || order.status !== 'ACTIVE') return null;
  if (order.startAt > now || (order.endAt && order.endAt <= now)) return null;
  return order;
}

// ---- Presenters ----------------------------------------------------------------------------------

function toItem(i: PantryItem) {
  return {
    id: i.id,
    code: i.code,
    name: i.name,
    category: i.category,
    priceMinor: i.priceMinor,
    taxName: i.taxName,
    taxRateBasisPoints: i.taxRateBasisPoints,
    serviceId: i.serviceId,
    isVeg: i.isVeg,
    dietTags: i.dietTags,
    isAvailable: i.isAvailable,
    version: i.version,
  };
}

function toOrder(o: PantryOrderWithLines, patient: { fullName: string; mrn: string } | undefined, allergies: string[], names: Map<string, string>) {
  return {
    id: o.id,
    orderNumber: o.orderNumber,
    admissionId: o.admissionId,
    patientId: o.patientId,
    patientName: patient?.fullName ?? 'Unknown patient',
    mrn: patient?.mrn ?? '',
    allergies,
    wardName: o.wardName,
    bedCode: o.bedCode,
    orderedFor: o.orderedFor,
    notes: o.notes,
    status: o.status,
    lines: o.lines.map((l) => ({
      id: l.id,
      itemId: l.itemId,
      code: l.code,
      name: l.name,
      category: l.category,
      quantity: l.quantity,
      unitPriceMinor: l.unitPriceMinor,
      taxMinor: l.taxMinor,
      totalMinor: l.totalMinor,
    })),
    totalMinor: o.totalMinor,
    dietOverrideReason: o.dietOverrideReason,
    placedBy: { id: o.placedBy, name: names.get(o.placedBy) ?? null },
    placedAt: o.createdAt.toISOString(),
    preparingAt: o.preparingAt?.toISOString() ?? null,
    deliveredAt: o.deliveredAt?.toISOString() ?? null,
    deliveredByName: o.deliveredBy ? (names.get(o.deliveredBy) ?? null) : null,
    cancelledAt: o.cancelledAt?.toISOString() ?? null,
    cancelReason: o.cancelReason,
    billId: o.billId,
    chargeNote: o.chargeNote,
    version: o.version,
  };
}

async function presentOrders(ctx: AuthedContext, rows: PantryOrderWithLines[]) {
  const patientIds = [...new Set(rows.map((r) => r.patientId))];
  const [patients, allergyLists, names] = await Promise.all([
    patientsService.briefs(ctx, patientIds),
    Promise.all(patientIds.map(async (id) => [id, await patientsService.allergies(ctx, id)] as const)),
    usersService.names(ctx, rows.flatMap((r) => [r.placedBy, ...(r.deliveredBy ? [r.deliveredBy] : [])])),
  ]);
  const allergies = new Map(allergyLists);
  return rows.map((r) => toOrder(r, patients.get(r.patientId), allergies.get(r.patientId) ?? [], names));
}

async function itemOrThrow(ctx: AuthedContext, id: string, db: Db = prisma) {
  const row = await repo.findPantryItem(ctx.user.branchId, id, db);
  if (!row) throw notFound('Pantry item');
  return row;
}

async function orderOrThrow(ctx: AuthedContext, id: string, db: Db = prisma) {
  const row = await repo.findPantryOrder(ctx.user.branchId, id, db);
  if (!row) throw notFound('Pantry order');
  return row;
}

// A linked service gives the bill category and HSN/SAC of the item's bill lines.
async function serviceFields(ctx: AuthedContext, serviceId: string | null, db: Db) {
  if (!serviceId) return { billCategory: 'DIET', hsnSac: null };
  const service = (await settingsService.pricedServices(ctx, [serviceId], db)).get(serviceId);
  if (!service) throw businessRule('SERVICE_NOT_FOUND', 'The linked service was not found in the service master.');
  return { billCategory: service.category ?? 'OTHER', hsnSac: service.hsnSac ?? null };
}

// The patient must be admitted right now, and alive.
async function admittedPatient(ctx: AuthedContext, admissionId: string, db: Db) {
  const admission = await ipdService.admissionBrief(ctx, admissionId, db);
  if (admission.status !== 'ADMITTED') throw businessRule('ADMISSION_NOT_ACTIVE', 'This patient has been discharged. Pantry orders are only for admitted patients.');
  const patient = await patientsService.brief(ctx, admission.patientId, db);
  if (patient.deceasedAt) throw businessRule('PATIENT_DECEASED', 'This patient is recorded as deceased. Pantry orders cannot be placed.');
  return { admission, patient };
}

async function nextOrderNumber(ctx: AuthedContext, tx: Db) {
  try {
    return await settingsService.nextId(ctx, 'diet_pantry_order', tx);
  } catch (err) {
    // No ID format set up yet: the order goes without a number.
    if ((err as { code?: string }).code === 'ID_FORMAT_MISSING') return null;
    throw err;
  }
}

export const pantryService = {
  // ---- Menu --------------------------------------------------------------------------------------

  async listItems(ctx: AuthedContext, query: ListPantryItemsQuery) {
    const { rows, total } = await repo.listPantryItems(ctx.user.branchId, query);
    return toPage(rows.map(toItem), total, query);
  },

  async createItem(ctx: AuthedContext, input: CreatePantryItemInput) {
    return prisma.$transaction(async (tx) => {
      if (await repo.findPantryItemByCode(ctx.user.branchId, input.code, tx)) throw businessRule('DUPLICATE_PANTRY_ITEM', `A pantry item with code ${input.code} already exists.`);
      const row = await repo.createPantryItem({ ...scope(ctx), ...stamp(ctx), ...input, ...(await serviceFields(ctx, input.serviceId, tx)) }, tx);
      await auditService.record(ctx, { action: 'create', entity: 'pantry_item', entityId: row.id, summary: `Added pantry item ${row.code} ${row.name} at ${rupees(row.priceMinor)}` }, tx);
      return toItem(row);
    });
  },

  async updateItem(ctx: AuthedContext, id: string, input: UpdatePantryItemInput) {
    return prisma.$transaction(async (tx) => {
      const before = await itemOrThrow(ctx, id, tx);
      assertVersion('pantry item', before, input.version);
      const same = await repo.findPantryItemByCode(ctx.user.branchId, input.code, tx);
      if (same && same.id !== id) throw businessRule('DUPLICATE_PANTRY_ITEM', `A pantry item with code ${input.code} already exists.`);
      const { version, ...fields } = input;
      const after = await repo
        .updatePantryItem(id, { ...fields, ...(await serviceFields(ctx, input.serviceId, tx)), updatedBy: ctx.user.id }, version, tx)
        .catch(() => {
          throw staleRecord('pantry item');
        });
      const changes = diffChanges(before, after, ['code', 'name', 'category', 'priceMinor', 'taxName', 'taxRateBasisPoints', 'serviceId', 'isVeg', 'dietTags', 'isAvailable'] as const);
      await auditService.record(ctx, { action: 'update', entity: 'pantry_item', entityId: id, summary: `Updated pantry item ${after.code} ${after.name}`, changes }, tx);
      return toItem(after);
    });
  },

  // ---- Ordering ----------------------------------------------------------------------------------

  // Admitted patients to order for, found by name, MRN, phone or admission number.
  async admitted(ctx: AuthedContext, query: { search?: string; page: number; pageSize: number }) {
    const result = await ipdService.listAdmissions(ctx, { status: 'ADMITTED', search: query.search, page: query.page, pageSize: query.pageSize });
    return toPage(
      result.data.map((a) => ({ admissionId: a.id, admissionNumber: a.admissionNumber, patientId: a.patientId, patientName: a.patientName, mrn: a.uhid, wardName: a.wardName, bedCode: a.bedCode })),
      result.total,
      query,
    );
  },

  // What the order screen needs before staff pick items: the bed, the diet in force and allergies.
  async orderContext(ctx: AuthedContext, admissionId: string) {
    const admission = await ipdService.admissionBrief(ctx, admissionId);
    const [patient, allergies, active] = await Promise.all([
      patientsService.brief(ctx, admission.patientId),
      patientsService.allergies(ctx, admission.patientId),
      repo.findActiveOrder(ctx.user.branchId, admissionId),
    ]);
    const order = inForce(active, new Date());
    await auditService.record(ctx, { action: 'read', entity: 'pantry_order', entityId: admissionId, patientId: admission.patientId, summary: `Opened a pantry order for admission ${admission.admissionNumber}` });
    return {
      admissionId: admission.id,
      admissionNumber: admission.admissionNumber,
      patientId: admission.patientId,
      patientName: patient.fullName,
      mrn: patient.mrn,
      admitted: admission.status === 'ADMITTED' && !patient.deceasedAt,
      wardName: admission.wardName,
      bedCode: admission.bedCode,
      allergies,
      diet: order ? dietNeeds(order) : null,
    };
  },

  async placeOrder(ctx: AuthedContext, admissionId: string, input: CreatePantryOrderInput) {
    return prisma.$transaction(async (tx) => {
      const { admission, patient } = await admittedPatient(ctx, admissionId, tx);
      const items = new Map((await repo.findPantryItems(ctx.user.branchId, input.lines.map((l) => l.itemId), tx)).map((i) => [i.id, i]));
      for (const l of input.lines) {
        const item = items.get(l.itemId);
        if (!item) throw notFound('Pantry item');
        if (!item.isAvailable) throw businessRule('PANTRY_ITEM_UNAVAILABLE', `${item.name} is not available now. Take it off the order.`);
      }

      // Diet safety applies to food and drink the patient will eat, not to attendant orders.
      if (input.orderedFor === 'PATIENT') {
        const active = inForce(await repo.findActiveOrder(ctx.user.branchId, admissionId, tx), new Date());
        const diet = active ? dietNeeds(active) : null;
        const eaten = input.lines.map((l) => items.get(l.itemId)!).filter((i) => eatenByPatient(i.category));
        if (diet?.nilByMouth && eaten.length > 0) {
          throw businessRule('NIL_BY_MOUTH', `The patient is nil by mouth (${diet.dietName}). Food and drinks cannot be ordered for them; attendant items can.`, { items: eaten.map((i) => i.name) });
        }
        const conflicts = diet ? eaten.map((i) => ({ itemId: i.id, name: i.name, missing: missingTags(i, diet.needs) })).filter((c) => c.missing.length > 0) : [];
        if (conflicts.length > 0 && !input.dietOverride) {
          throw businessRule('DIET_CONFLICT', `Some items do not suit the patient's ${diet!.dietName} diet: ${conflicts.map((c) => c.name).join(', ')}. Confirm with a reason to order anyway.`, { conflicts });
        }
        if (conflicts.length > 0 && !input.dietOverrideReason) throw businessRule('OVERRIDE_REASON_REQUIRED', 'Give the reason for ordering items outside the patient’s diet.');
        if (conflicts.length === 0) input = { ...input, dietOverride: false, dietOverrideReason: null };
      } else {
        input = { ...input, dietOverride: false, dietOverrideReason: null };
      }

      // Name, price and tax are copied from the menu now: later menu changes do not touch this order.
      const lines = input.lines.map((l) => {
        const item = items.get(l.itemId)!;
        const gross = item.priceMinor * l.quantity;
        const taxMinor = item.taxName ? Math.round((gross * item.taxRateBasisPoints) / 10_000) : 0;
        return {
          ...scope(ctx),
          ...stamp(ctx),
          itemId: item.id,
          code: item.code,
          name: item.name,
          category: item.category,
          billCategory: item.billCategory,
          hsnSac: item.hsnSac,
          quantity: l.quantity,
          unitPriceMinor: item.priceMinor,
          taxName: item.taxName,
          taxRateBasisPoints: item.taxName ? item.taxRateBasisPoints : 0,
          taxMinor,
          totalMinor: gross + taxMinor,
        };
      });
      const totalMinor = lines.reduce((sum, l) => sum + l.totalMinor, 0);
      const orderNumber = await nextOrderNumber(ctx, tx);
      const row = await repo.createPantryOrder(
        {
          ...scope(ctx),
          ...stamp(ctx),
          orderNumber,
          admissionId,
          patientId: admission.patientId,
          wardName: admission.wardName,
          bedCode: admission.bedCode,
          orderedFor: input.orderedFor,
          notes: input.notes,
          totalMinor,
          dietOverrideReason: input.dietOverride ? input.dietOverrideReason : null,
          placedBy: ctx.user.id,
        },
        lines,
        tx,
      );
      await auditService.record(
        ctx,
        {
          action: 'create',
          entity: 'pantry_order',
          entityId: row.id,
          patientId: admission.patientId,
          summary: `Placed pantry order${orderNumber ? ` ${orderNumber}` : ''} for ${admission.wardName} bed ${admission.bedCode}: ${lines.map((l) => `${l.quantity} x ${l.name}`).join(', ')} (${rupees(totalMinor)})${input.dietOverride ? `. Outside the diet: ${input.dietOverrideReason}` : ''}`,
        },
        tx,
      );
      return toOrder(row, patient, [], new Map([[ctx.user.id, ctx.user.name]]));
    });
  },

  // ---- Queue -------------------------------------------------------------------------------------

  async listOrders(ctx: AuthedContext, query: ListPantryOrdersQuery) {
    const { rows, total } = await repo.listPantryOrders(ctx.user.branchId, query);
    const data = await presentOrders(ctx, rows);
    // The queue shows patients' names and allergies: the read is audited per patient.
    for (const patientId of new Set(rows.map((r) => r.patientId))) {
      await auditService.record(ctx, { action: 'read', entity: 'pantry_order', entityId: patientId, patientId, summary: 'Viewed the pantry order queue' });
    }
    return toPage(data, total, query);
  },

  async startPreparing(ctx: AuthedContext, id: string, input: { version: number }) {
    return prisma.$transaction(async (tx) => {
      const before = await orderOrThrow(ctx, id, tx);
      if (before.status !== 'PLACED') throw businessRule('PANTRY_ORDER_NOT_PLACED', 'Only a newly placed order can be started.');
      assertVersion('pantry order', before, input.version);
      const after = await repo.movePantryOrder(id, ['PLACED'], { status: 'PREPARING', preparingAt: new Date(), preparingBy: ctx.user.id, updatedBy: ctx.user.id }, input.version, tx).catch(() => {
        throw staleRecord('pantry order');
      });
      await auditService.record(ctx, { action: 'update', entity: 'pantry_order', entityId: id, patientId: before.patientId, summary: `Started preparing pantry order ${before.orderNumber ?? id}` }, tx);
      return (await presentOrders(ctx, [after]))[0]!;
    });
  },

  // Delivered to the bed: the lines go on the stay's running bill in the same transaction, once.
  // A stay with no open running bill (or one already final) still gets its delivery; the order
  // keeps a note so billing can add it by hand.
  async deliver(ctx: AuthedContext, id: string, input: { version: number }) {
    return prisma.$transaction(async (tx) => {
      const before = await orderOrThrow(ctx, id, tx);
      if (before.status !== 'PLACED' && before.status !== 'PREPARING') throw businessRule('PANTRY_ORDER_CLOSED', `This order is already ${before.status.toLowerCase()}.`);
      assertVersion('pantry order', before, input.version);
      const moved = await repo
        .movePantryOrder(id, ['PLACED', 'PREPARING'], { status: 'DELIVERED', deliveredAt: new Date(), deliveredBy: ctx.user.id, updatedBy: ctx.user.id }, input.version, tx)
        .catch(() => {
          throw staleRecord('pantry order');
        });

      const admission = await ipdService.admissionBrief(ctx, before.admissionId, tx);
      const label = before.orderNumber ?? `for bed ${before.bedCode}`;
      let charge: { billId: string | null; chargeNote: string | null };
      if (!admission.billId) {
        charge = { billId: null, chargeNote: 'The stay has no running bill: add these items to the patient’s bill by hand.' };
      } else {
        const charged = await billingService.changeRunningBill(
          ctx,
          admission.billId,
          {
            summary: `Pantry order ${label} delivered`,
            add: before.lines.map((l) => ({
              code: l.code,
              name: before.orderedFor === 'ATTENDANT' ? `${l.name} (attendant)` : l.name,
              quantity: l.quantity,
              unitPriceMinor: l.unitPriceMinor,
              tax: l.taxName ? { name: l.taxName, rateBasisPoints: l.taxRateBasisPoints } : null,
              hsnSac: l.hsnSac,
              category: l.billCategory,
            })),
          },
          tx,
        );
        charge = charged ? { billId: admission.billId, chargeNote: null } : { billId: null, chargeNote: 'The running bill is already final: add these items to a new bill.' };
      }
      const after = await repo.setPantryCharge(id, charge, tx);
      await auditService.record(
        ctx,
        {
          action: 'update',
          entity: 'pantry_order',
          entityId: id,
          patientId: before.patientId,
          summary: `Delivered pantry order ${label} to ${moved.wardName} bed ${moved.bedCode}${charge.billId ? `, ${rupees(before.totalMinor)} added to the running bill` : `. Not charged: ${charge.chargeNote}`}`,
        },
        tx,
      );
      return (await presentOrders(ctx, [after]))[0]!;
    });
  },

  // Only before delivery. A cancelled order is never charged.
  async cancel(ctx: AuthedContext, id: string, input: CancelPantryOrderInput) {
    return prisma.$transaction(async (tx) => {
      const before = await orderOrThrow(ctx, id, tx);
      if (before.status !== 'PLACED' && before.status !== 'PREPARING') throw businessRule('PANTRY_ORDER_CLOSED', `This order is already ${before.status.toLowerCase()} and cannot be cancelled.`);
      assertVersion('pantry order', before, input.version);
      const after = await repo
        .movePantryOrder(id, ['PLACED', 'PREPARING'], { status: 'CANCELLED', cancelledAt: new Date(), cancelledBy: ctx.user.id, cancelReason: input.reason, updatedBy: ctx.user.id }, input.version, tx)
        .catch(() => {
          throw staleRecord('pantry order');
        });
      await auditService.record(ctx, { action: 'update', entity: 'pantry_order', entityId: id, patientId: before.patientId, summary: `Cancelled pantry order ${before.orderNumber ?? id}: ${input.reason}` }, tx);
      return (await presentOrders(ctx, [after]))[0]!;
    });
  },
};
