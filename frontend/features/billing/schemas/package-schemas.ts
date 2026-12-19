import { z } from "zod";
import { parseMoneyToMinor } from "@/shared/lib/format";
import type { PackageBody } from "../api/billing-api";

// The package master form. Inputs are strings; the schema turns them into the API body.
const whole = (min: number, max: number, message: string) =>
  z
    .string()
    .trim()
    .regex(/^\d+$/, "Enter a whole number")
    .transform(Number)
    .refine((n) => n >= min && n <= max, message);

const percent = z
  .string()
  .trim()
  .transform((v, ctx) => {
    if (v === "") return 0;
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(v) || Number(v) > 100) {
      ctx.addIssue({ code: "custom", message: "Enter a percent from 0 to 100" });
      return z.NEVER;
    }
    return Math.round(Number(v) * 100);
  });

export const packageSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(1, "Enter a code")
      .max(20)
      .regex(/^[A-Za-z0-9_-]+$/, "Letters, digits, - and _ only"),
    name: z.string().trim().min(2, "Enter a name").max(120),
    price: z
      .string()
      .trim()
      .transform((v, ctx) => {
        const minor = parseMoneyToMinor(v);
        if (minor === null) {
          ctx.addIssue({ code: "custom", message: "Enter an amount like 25000 or 25000.50" });
          return z.NEVER;
        }
        return minor;
      }),
    taxName: z
      .string()
      .trim()
      .max(60)
      .transform((v) => v || null),
    taxPercent: percent,
    validityDays: whole(1, 365, "Enter 1 to 365 days"),
    exclusions: z
      .string()
      .trim()
      .max(1000)
      .transform((v) => v || null),
    isActive: z.boolean(),
    services: z
      .array(z.object({ serviceId: z.string().min(1), name: z.string(), quantity: whole(1, 1000, "Enter 1 to 1000") }))
      .max(200)
      .refine((list) => new Set(list.map((s) => s.serviceId)).size === list.length, "A service is listed twice"),
  })
  .transform(
    (v): PackageBody => ({
      code: v.code.toUpperCase(),
      name: v.name,
      priceMinor: v.price,
      taxName: v.taxPercent > 0 ? (v.taxName ?? "GST") : null,
      taxRateBasisPoints: v.taxPercent,
      validityDays: v.validityDays,
      exclusions: v.exclusions,
      isActive: v.isActive,
      services: v.services.map((s) => ({ serviceId: s.serviceId, quantity: s.quantity })),
    }),
  );

export type PackageFormInput = z.input<typeof packageSchema>;
export type PackageFormValues = z.output<typeof packageSchema>;
