import { z } from "zod";
import { parseMoneyToMinor } from "@/shared/lib/format";
import type { PantryItemBody, PantryOrderBody } from "../api/diet-api";
import { PANTRY_CATEGORIES, PANTRY_DIET_TAGS } from "../types";

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null);

export const pantryItemSchema = z
  .object({
    code: z.string().trim().min(1, "Enter the item code").max(30),
    name: z.string().trim().min(2, "Enter the item name").max(120),
    category: z.enum(PANTRY_CATEGORIES),
    price: z
      .string()
      .trim()
      .refine((v) => parseMoneyToMinor(v) !== null, "Enter the price, e.g. 20 or 20.50")
      .transform((v) => parseMoneyToMinor(v) ?? 0),
    taxName: optional(40),
    // Percent typed by staff, e.g. "5"; sent as basis points.
    taxRate: z
      .string()
      .trim()
      .refine((v) => v === "" || (/^\d{1,3}(\.\d{1,2})?$/.test(v) && Number(v) <= 100), "Enter the rate in percent, e.g. 5")
      .transform((v) => (v === "" ? 0 : Math.round(Number(v) * 100))),
    isVeg: z.boolean(),
    dietTags: z.array(z.enum(PANTRY_DIET_TAGS)),
    isAvailable: z.boolean(),
  })
  .refine((v) => v.taxRate === 0 || !!v.taxName, { path: ["taxName"], message: "Name the tax, e.g. GST 5%" });

export type PantryItemFormInput = z.input<typeof pantryItemSchema>;
export type PantryItemFormValues = z.output<typeof pantryItemSchema>;

export function pantryItemToBody(v: PantryItemFormValues, serviceId: string | null = null): PantryItemBody & { isAvailable: boolean } {
  return {
    code: v.code.toUpperCase(),
    name: v.name,
    category: v.category,
    priceMinor: v.price,
    taxName: v.taxName,
    taxRateBasisPoints: v.taxName ? v.taxRate : 0,
    serviceId,
    isVeg: v.isVeg,
    dietTags: v.dietTags,
    isAvailable: v.isAvailable,
  };
}

export const pantryOrderSchema = z
  .object({
    orderedFor: z.enum(["PATIENT", "ATTENDANT"]),
    // Quantity typed per menu item; blank or 0 means not ordered.
    quantities: z.record(z.string(), z.string().trim().refine((v) => v === "" || (/^\d{1,2}$/.test(v) && Number(v) <= 50), "1 to 50")),
    notes: optional(300),
    dietOverride: z.boolean(),
    dietOverrideReason: optional(300),
  })
  .refine((v) => Object.values(v.quantities).some((q) => Number(q) > 0), { path: ["quantities"], message: "Add at least one item" })
  .refine((v) => !v.dietOverride || !!v.dietOverrideReason, { path: ["dietOverrideReason"], message: "Give the reason for ordering outside the diet" });

export type PantryOrderFormInput = z.input<typeof pantryOrderSchema>;
export type PantryOrderFormValues = z.output<typeof pantryOrderSchema>;

export function pantryOrderToBody(v: PantryOrderFormValues): PantryOrderBody {
  return {
    orderedFor: v.orderedFor,
    lines: Object.entries(v.quantities)
      .filter(([, q]) => Number(q) > 0)
      .map(([itemId, q]) => ({ itemId, quantity: Number(q) })),
    notes: v.notes,
    dietOverride: v.dietOverride,
    dietOverrideReason: v.dietOverride ? v.dietOverrideReason : null,
  };
}

export const cancelReasonSchema = z.object({ reason: z.string().trim().min(3, "Give the reason").max(300) });
