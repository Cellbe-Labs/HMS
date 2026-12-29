import { z } from "zod";
import { parseMoneyToMinor } from "@/shared/lib/format";
import type { CreatePharmacyPriceListInput, CreatePharmacySchemeInput, PharmacyPriceListItemInput, PriceListKind } from "../types";

// Form schemas for price lists, schemes and the medicine import (step 3). Inputs are strings from
// the form; each schema gives the body the API expects.

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const percent = (message = "Enter a whole percentage, 0 to 100") =>
  z
    .string()
    .trim()
    .refine((v) => /^\d{1,3}$/.test(v) && Number(v) <= 100, message)
    .transform(Number);

export const PRICE_LIST_KINDS: { value: PriceListKind; label: string }[] = [
  { value: "GENERAL", label: "General" },
  { value: "STAFF", label: "Staff" },
  { value: "INSURANCE", label: "Insurance" },
  { value: "CORPORATE", label: "Corporate" },
];

export const priceListSchema = z.object({
  name: z.string().trim().min(1, "Enter the price list's name").max(80, "Keep it under 80 characters"),
  kind: z.enum(["GENERAL", "STAFF", "INSURANCE", "CORPORATE"]),
  discountPercent: percent(),
  isActive: z.boolean(),
});
export type PriceListFormInput = z.input<typeof priceListSchema>;
export type PriceListValues = z.output<typeof priceListSchema>;

export function priceListFormToBody(v: PriceListValues): CreatePharmacyPriceListInput {
  return { name: v.name, kind: v.kind, discountPercent: v.discountPercent, isActive: v.isActive };
}

// A medicine's own price (rupees, before GST) and/or percentage off on a price list. At least one.
export const priceListItemSchema = z
  .object({
    medicineId: z.string().min(1, "Choose a medicine"),
    price: z.string().trim(),
    discountPercent: z.string().trim(),
  })
  .superRefine((v, ctx) => {
    if (v.price === "" && v.discountPercent === "") {
      ctx.addIssue({ code: "custom", path: ["price"], message: "Give a price, a percentage off, or both" });
    }
    if (v.price !== "" && parseMoneyToMinor(v.price) === null) ctx.addIssue({ code: "custom", path: ["price"], message: "Enter an amount like 45 or 45.50" });
    if (v.discountPercent !== "" && !(/^\d{1,3}$/.test(v.discountPercent) && Number(v.discountPercent) <= 100)) {
      ctx.addIssue({ code: "custom", path: ["discountPercent"], message: "Enter a whole percentage, 0 to 100" });
    }
  });
export type PriceListItemFormInput = z.input<typeof priceListItemSchema>;

export function priceListItemToBody(v: { price: string; discountPercent: string }): PharmacyPriceListItemInput {
  return {
    priceMinor: v.price === "" ? null : parseMoneyToMinor(v.price),
    discountPercent: v.discountPercent === "" ? null : Number(v.discountPercent),
  };
}

const qty = (message: string) =>
  z
    .string()
    .trim()
    .refine((v) => /^\d{1,5}$/.test(v) && Number(v) >= 1 && Number(v) <= 10000, message)
    .transform(Number);

export const schemeSchema = z
  .object({
    medicineId: z.string().min(1, "Choose a medicine"),
    buyQty: qty("Enter 1 to 10000"),
    freeQty: qty("Enter 1 to 10000"),
    fromDate: z.string().regex(DAY, "Choose the first day"),
    toDate: z.string().refine((v) => v === "" || DAY.test(v), "Choose the last day").transform((v) => v || null),
    isActive: z.boolean(),
  })
  .refine((v) => v.toDate === null || v.toDate >= v.fromDate, { path: ["toDate"], message: "The last day cannot be before the first day" });
export type SchemeFormInput = z.input<typeof schemeSchema>;
export type SchemeValues = z.output<typeof schemeSchema>;

export function schemeFormToBody(v: SchemeValues): CreatePharmacySchemeInput {
  return { medicineId: v.medicineId, buyQty: v.buyQty, freeQty: v.freeQty, fromDate: v.fromDate, toDate: v.toDate, isActive: v.isActive };
}

// The import takes CSV text up to this size (the API's limit).
export const IMPORT_MAX_CHARS = 900_000;

export function checkImportText(text: string): string | null {
  if (!text.trim()) return "The file is empty.";
  if (text.length > IMPORT_MAX_CHARS) return "The file is too large. Split it into smaller files.";
  if (text.trim().split(/\r?\n/).length < 2) return "The file needs a header line and at least one medicine.";
  return null;
}

// Counter pricing settings, only changed with pharmacy.pricing.manage.
export const marginFloorSchema = percent();
