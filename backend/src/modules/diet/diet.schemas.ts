import { z } from 'zod';
import { version } from '../../common/optimistic-lock.ts';
import { booleanQuery, paginationQuery, sortQuery } from '../../common/pagination.ts';

export const DIET_TEXTURES = ['NORMAL', 'SOFT', 'MINCED', 'PUREED', 'LIQUID'] as const;
export const DIET_MEALS = ['BREAKFAST', 'LUNCH', 'SNACKS', 'DINNER'] as const;
export const DIET_ORDER_STATUSES = ['ACTIVE', 'SUPERSEDED', 'STOPPED'] as const;
export type DietMeal = (typeof DIET_MEALS)[number];

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => value || null);

export const idParams = z.object({ id: z.uuid() });
export const admissionParams = z.object({ admissionId: z.uuid() });

// ---- Diet types --------------------------------------------------------------------------------

export const listDietTypesQuery = paginationQuery.extend({
  // Inactive types are hidden unless asked for (the masters screen shows them).
  includeInactive: booleanQuery,
  sort: sortQuery(['name', 'createdAt']),
});

const typeFields = {
  name: z.string().trim().min(2, 'Enter the diet name').max(80),
  description: optionalText(300),
  dailyChargeMinor: z.number().int().nonnegative().nullish().transform((v) => v ?? null),
  serviceId: z.uuid().nullish().transform((v) => v ?? null),
};

export const createDietTypeBody = z.object(typeFields);
export const updateDietTypeBody = z.object({ version, ...typeFields, isActive: z.boolean() });

// ---- Orders ------------------------------------------------------------------------------------

export const createDietOrderBody = z
  .object({
    dietTypeId: z.uuid({ error: 'Choose the diet' }),
    texture: z.enum(DIET_TEXTURES).default('NORMAL'),
    restrictions: optionalText(500),
    // Empty for nil by mouth.
    meals: z.array(z.enum(DIET_MEALS)).max(4).refine((m) => new Set(m).size === m.length, 'Each meal once'),
    startAt: z.iso.datetime({ offset: true }).nullish().transform((v) => (v ? new Date(v) : null)),
    endAt: z.iso.datetime({ offset: true }).nullish().transform((v) => (v ? new Date(v) : null)),
    notes: optionalText(500),
  })
  .refine((b) => !b.endAt || !b.startAt || b.endAt > b.startAt, { path: ['endAt'], message: 'The end must be after the start' });

export const stopDietOrderBody = z.object({ version, reason: z.string().trim().min(3, 'Give the reason').max(300) });

// ---- Kitchen -----------------------------------------------------------------------------------

export const kitchenQuery = z.object({ date: z.iso.date().optional() });

export const markServedBody = z.object({
  orderId: z.uuid(),
  meal: z.enum(DIET_MEALS),
  date: z.iso.date(),
});

export type ListDietTypesQuery = z.infer<typeof listDietTypesQuery>;
export type CreateDietTypeInput = z.infer<typeof createDietTypeBody>;
export type UpdateDietTypeInput = z.infer<typeof updateDietTypeBody>;
export type CreateDietOrderInput = z.infer<typeof createDietOrderBody>;
export type StopDietOrderInput = z.infer<typeof stopDietOrderBody>;
export type MarkServedInput = z.infer<typeof markServedBody>;

// ---- Pantry ------------------------------------------------------------------------------------

export const PANTRY_CATEGORIES = ['FOOD', 'BEVERAGE', 'ATTENDANT_MEAL', 'TOILETRY', 'OTHER'] as const;
export const PANTRY_ORDER_STATUSES = ['PLACED', 'PREPARING', 'DELIVERED', 'CANCELLED'] as const;
export const PANTRY_ORDER_FOR = ['PATIENT', 'ATTENDANT'] as const;
// Tags a menu item can carry, matched against the patient's diet order.
export const PANTRY_DIET_TAGS = ['SUGAR_FREE', 'SOFT', 'LIQUID', 'LOW_SALT', 'LOW_FAT', 'HIGH_PROTEIN'] as const;
export type PantryCategory = (typeof PANTRY_CATEGORIES)[number];
export type PantryDietTag = (typeof PANTRY_DIET_TAGS)[number];

export const listPantryItemsQuery = paginationQuery.extend({
  category: z.enum(PANTRY_CATEGORIES).optional(),
  // Switched-off items are hidden unless asked for (the menu screen shows them).
  includeUnavailable: booleanQuery,
  sort: sortQuery(['code', 'name', 'category', 'priceMinor']),
});

const pantryItemFields = {
  code: z.string().trim().min(1, 'Enter the item code').max(30).transform((v) => v.toUpperCase()),
  name: z.string().trim().min(2, 'Enter the item name').max(120),
  category: z.enum(PANTRY_CATEGORIES),
  priceMinor: z.number().int().nonnegative().max(100_000_000),
  taxName: optionalText(40),
  taxRateBasisPoints: z.number().int().min(0).max(10_000).default(0),
  serviceId: z.uuid().nullish().transform((v) => v ?? null),
  isVeg: z.boolean().default(true),
  dietTags: z
    .array(z.enum(PANTRY_DIET_TAGS))
    .max(PANTRY_DIET_TAGS.length)
    .default([])
    .transform((t) => [...new Set(t)]),
};

const taxNamed = (b: { taxName: string | null; taxRateBasisPoints: number }) => b.taxRateBasisPoints === 0 || !!b.taxName;
export const createPantryItemBody = z.object(pantryItemFields).refine(taxNamed, { path: ['taxName'], message: 'Name the tax, e.g. GST 5%' });
export const updatePantryItemBody = z.object({ version, ...pantryItemFields, isAvailable: z.boolean() }).refine(taxNamed, { path: ['taxName'], message: 'Name the tax, e.g. GST 5%' });

export const createPantryOrderBody = z.object({
  orderedFor: z.enum(PANTRY_ORDER_FOR).default('PATIENT'),
  lines: z
    .array(z.object({ itemId: z.uuid(), quantity: z.number().int().min(1).max(50) }))
    .min(1, 'Add at least one item')
    .max(30)
    .refine((l) => new Set(l.map((x) => x.itemId)).size === l.length, 'Each item once'),
  notes: optionalText(300),
  // Required (with a reason) when an item does not match the patient's diet order.
  dietOverride: z.boolean().default(false),
  dietOverrideReason: optionalText(300),
});

export const listPantryOrdersQuery = paginationQuery.extend({
  // OPEN: orders still to work (placed or preparing).
  status: z.enum([...PANTRY_ORDER_STATUSES, 'OPEN']).optional(),
  admissionId: z.uuid().optional(),
  sort: sortQuery(['createdAt', 'bedCode']),
});

export const pantryVersionBody = z.object({ version });
export const cancelPantryOrderBody = z.object({ version, reason: z.string().trim().min(3, 'Give the reason').max(300) });

export type ListPantryItemsQuery = z.infer<typeof listPantryItemsQuery>;
export type CreatePantryItemInput = z.infer<typeof createPantryItemBody>;
export type UpdatePantryItemInput = z.infer<typeof updatePantryItemBody>;
export type CreatePantryOrderInput = z.infer<typeof createPantryOrderBody>;
export type ListPantryOrdersQuery = z.infer<typeof listPantryOrdersQuery>;
export type CancelPantryOrderInput = z.infer<typeof cancelPantryOrderBody>;
export const pantryAdmittedQuery = paginationQuery;
