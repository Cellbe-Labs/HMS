import { z } from "zod";
import { parseMoneyToMinor } from "@/shared/lib/format";
import type { CreatePaymentBody, CreatePurchaseOrderBody, CreateSupplierReturnBody, CreditSupplierReturnBody, DrugSchedule, StorageCondition, VedClass, CreateIndentBody, DispenseBody, DispenseIndentBody, MedicineBody, PurchaseBody, ReturnBody, SaleBody } from "../types";

// Form schemas for pharmacy. Inputs arrive as strings from the form; each schema turns them into
// the body the API expects (numbers, paise, nulls for empty fields).

const WHOLE = /^\d+$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const text = (max: number) => z.string().trim().max(max, `Keep it under ${max} characters`);
const required = (max: number, message: string) => text(max).min(1, message);
const orNull = (max: number) => text(max).transform((v) => v || null);

// Money and stock are whole numbers in 32-bit columns; keep typed values well inside them.
export const MAX_MINOR = 1_000_000_000; // ₹1,00,00,000 in paise
export const MAX_QUANTITY = 1_000_000;

// Rupees typed as "45" or "45.50", sent as paise. Empty is 0 where allowed.
const rupees = (emptyIsZero: boolean, maxMinor = MAX_MINOR) =>
  z
    .string()
    .trim()
    .transform((value, ctx) => {
      if (value === "" && emptyIsZero) return 0;
      const minor = parseMoneyToMinor(value);
      if (minor === null) {
        ctx.addIssue({ code: "custom", message: "Enter an amount like 45 or 45.50" });
        return z.NEVER;
      }
      if (minor > maxMinor) {
        ctx.addIssue({ code: "custom", message: `Enter at most ₹${(maxMinor / 100).toFixed(2)}` });
        return z.NEVER;
      }
      return minor;
    });

// A quantity typed as a string: empty is allowed (left out) where `optional`; otherwise a whole
// number from 1 to `max`.
const isQuantity = (v: string, max: number) => WHOLE.test(v) && Number(v) >= 1 && Number(v) <= max;

const wholeNumber = (min: number, max: number, message: string) =>
  z
    .string()
    .trim()
    .regex(WHOLE, "Enter a whole number")
    .transform(Number)
    .refine((n) => n >= min && n <= max, message);

// ---- Medicine master -------------------------------------------------------

export const medicineSchema = z.object({
  code: required(30, "Enter a code").transform((v) => v.toUpperCase()),
  name: required(120, "Enter the medicine's name"),
  genericName: orNull(120),
  category: orNull(60),
  form: required(30, "Enter the form, like Tablet or Syrup"),
  strength: orNull(60),
  unit: required(20, "Enter the unit it is sold by, like strip"),
  price: rupees(false),
  taxPercent: wholeNumber(0, 100, "Enter 0 to 100"),
  // Optional HSN code for GST invoices: 4 to 8 digits.
  hsnCode: z
    .string()
    .trim()
    .regex(/^(\d{4,8})?$/, "Enter the HSN code as 4 to 8 digits")
    .default("")
    .transform((v) => v || null),
  reorderLevel: wholeNumber(0, 1_000_000, "Enter 0 or more"),
  // Blank: the API plans to twice the reorder level / no lead time recorded.
  maxLevel: z
    .string()
    .trim()
    .regex(/^(\d{1,7})?$/, "Enter a whole number")
    .default("")
    .transform((v) => (v === "" ? null : Number(v))),
  leadTimeDays: z
    .string()
    .trim()
    .regex(/^(\d{1,3})?$/, "Enter a whole number")
    .default("")
    .transform((v) => (v === "" ? null : Number(v)))
    .refine((v) => v === null || v <= 365, "Enter 0 to 365"),
  // "" for a medicine that is not a controlled drug.
  schedule: z.enum(["", "H", "H1", "X", "NDPS"]).default("").transform((v): DrugSchedule | null => (v === "" ? null : v)),
  // Drug master (step 3). Blank means none.
  manufacturer: orNull(120).default(null),
  brandName: orNull(120).default(null),
  composition: orNull(300).default(null),
  unitsPerPack: z
    .string()
    .trim()
    .regex(/^(\d{1,6})?$/, "Enter a whole number")
    .default("")
    .transform((v) => (v === "" ? null : Number(v)))
    .refine((v) => v === null || (v >= 1 && v <= 100000), "Enter 1 to 100000"),
  packLabel: orNull(40).default(null),
  barcode: z
    .string()
    .trim()
    .regex(/^([A-Za-z0-9._-]{4,40})?$/, "Use 4 to 40 letters, digits, dots, dashes or underscores")
    .default("")
    .transform((v) => v || null),
  rackLocation: orNull(40).default(null),
  storageCondition: z.enum(["", "ROOM", "COLD_CHAIN_2_8C", "FREEZER", "PROTECT_FROM_LIGHT"]).default("").transform((v): StorageCondition | null => (v === "" ? null : v)),
  drugClass: orNull(60).default(null),
  inFormulary: z.boolean().default(true),
  vedClass: z.enum(["", "V", "E", "D"]).default("").transform((v): VedClass | null => (v === "" ? null : v)),
  // Why the price, GST or HSN code changed; asked for only when one of them does (see priceChangeNeedsReason).
  changeReason: orNull(200).default(null),
});

// True when saving a medicine would change its price, GST rate or HSN code: the form then asks why.
export function priceChangeNeedsReason(
  before: { priceMinor: number; taxPercent: number; hsnCode: string | null },
  after: { priceMinor: number; taxPercent: number; hsnCode: string | null },
) {
  return before.priceMinor !== after.priceMinor || before.taxPercent !== after.taxPercent || (before.hsnCode ?? null) !== (after.hsnCode ?? null);
}

export type MedicineFormInput = z.input<typeof medicineSchema>;
export type MedicineValues = z.output<typeof medicineSchema>;

export function medicineFormToBody({ price, ...rest }: MedicineValues): MedicineBody & { changeReason: string | null } {
  return { ...rest, priceMinor: price };
}

// ---- Purchase (goods received) ---------------------------------------------

// Today as YYYY-MM-DD in the browser's time zone, to refuse expired stock on receipt.
function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const purchaseLineSchema = z.object({
  medicineId: z.string().min(1, "Choose a medicine"),
  batchNumber: required(40, "Enter the batch number"),
  expiryDate: z.string().regex(DAY, "Enter the expiry date").refine((v) => !DAY.test(v) || v >= localToday(), "Expiry date is already past"),
  quantity: wholeNumber(1, MAX_QUANTITY, `Enter 1 to ${MAX_QUANTITY}`),
  // Scheme units given free; they join the same batch.
  freeQuantity: z
    .string()
    .trim()
    .regex(/^(\d{1,7})?$/, "Enter a whole number")
    .default("")
    .transform((v) => (v === "" ? 0 : Number(v))),
  unitCost: rupees(false),
  mrp: rupees(true),
  discount: rupees(true).prefault(""),
  taxPercent: z
    .string()
    .trim()
    .regex(/^(\d{1,3})?$/, "Enter 0 to 100")
    .default("")
    .transform((v) => (v === "" ? 0 : Number(v)))
    .refine((v) => v <= 100, "Enter 0 to 100"),
});

export const purchaseSchema = z.object({
  supplierId: z.string().min(1, "Choose the supplier"),
  supplierInvoiceNumber: orNull(50),
  invoiceDate: z
    .string()
    .trim()
    .refine((v) => v === "" || DAY.test(v), "Enter a valid date")
    .transform((v) => v || null),
  note: orNull(300),
  purchaseOrderId: z.string().default("").transform((v) => v || null),
  // The store the stock goes into: "" or "main" is the main store.
  storeId: z.string().default("").transform((v) => (v === "main" ? "" : v) || null),
  freight: rupees(true).prefault(""),
  invoiceTotal: z
    .string()
    .trim()
    .default("")
    .transform((v, ctx) => {
      if (v === "") return null;
      const minor = parseMoneyToMinor(v);
      if (minor === null) {
        ctx.addIssue({ code: "custom", message: "Enter an amount like 4500 or 4500.50" });
        return z.NEVER;
      }
      return minor;
    }),
  lines: z.array(purchaseLineSchema).min(1, "Add at least one medicine"),
});

export type PurchaseFormInput = z.input<typeof purchaseSchema>;
export type PurchaseValues = z.output<typeof purchaseSchema>;

export function purchaseFormToBody(values: PurchaseValues, acceptMismatch = false): PurchaseBody {
  const { freight, invoiceTotal, ...rest } = values;
  return {
    ...rest,
    freightMinor: freight,
    invoiceTotalMinor: invoiceTotal,
    acceptMismatch,
    lines: values.lines.map(({ unitCost, mrp, discount, ...line }) => ({ ...line, unitCostMinor: unitCost, mrpMinor: mrp, discountMinor: discount })),
  };
}

// One line as the API prices it: discount off the paid amount, then tax on what is left.
export function purchaseLinePrice(line: { quantity: string; unitCost: string; discount?: string; taxPercent?: string }) {
  const qty = WHOLE.test(line.quantity.trim()) ? Number(line.quantity) : 0;
  const gross = qty * (parseMoneyToMinor(line.unitCost) ?? 0);
  const net = gross - Math.min(gross, parseMoneyToMinor(line.discount ?? "") ?? 0);
  const taxPercent = WHOLE.test((line.taxPercent ?? "").trim()) ? Number(line.taxPercent) : 0;
  return net + Math.round((net * taxPercent) / 100);
}

// What a purchase costs, from the lines as typed; half-typed lines count as nothing.
export function purchaseTotalMinor(lines: readonly { quantity: string; unitCost: string; discount?: string; taxPercent?: string }[], freight = "") {
  return lines.reduce((sum, l) => sum + purchaseLinePrice(l), 0) + (parseMoneyToMinor(freight) ?? 0);
}

// ---- Purchase orders, payments, supplier ------------------------------------

export const purchaseOrderLineSchema = z.object({
  medicineId: z.string().min(1, "Choose a medicine"),
  quantity: wholeNumber(1, MAX_QUANTITY, `Enter 1 to ${MAX_QUANTITY}`),
  rate: rupees(true),
});

export const purchaseOrderSchema = z.object({
  supplierId: z.string().min(1, "Choose the supplier"),
  expectedDate: z
    .string()
    .trim()
    .refine((v) => v === "" || DAY.test(v), "Enter a valid date")
    .transform((v) => v || null),
  note: orNull(300),
  lines: z.array(purchaseOrderLineSchema).min(1, "Add at least one medicine"),
});

export type PurchaseOrderFormInput = z.input<typeof purchaseOrderSchema>;
export type PurchaseOrderValues = z.output<typeof purchaseOrderSchema>;

export function purchaseOrderToBody(values: PurchaseOrderValues): CreatePurchaseOrderBody {
  return { ...values, lines: values.lines.map(({ rate, ...l }) => ({ ...l, expectedRateMinor: rate })) };
}

export function orderTotalMinor(lines: readonly { quantity: string; rate: string }[]) {
  return lines.reduce((sum, l) => sum + (WHOLE.test(l.quantity.trim()) ? Number(l.quantity) : 0) * (parseMoneyToMinor(l.rate) ?? 0), 0);
}

export const paymentSchema = z
  .object({
    supplierId: z.string().min(1, "Choose the supplier"),
    purchaseId: z.string().default("").transform((v) => v || null),
    amount: rupees(false).refine((v) => v > 0, "Enter an amount above 0"),
    mode: z.enum(["CASH", "BANK", "UPI", "CHEQUE"]),
    reference: orNull(60),
    paidOn: z.string().regex(DAY, "Enter the date paid"),
    note: orNull(300),
  })
  .refine((v) => v.mode === "CASH" || v.reference !== null, { path: ["reference"], message: "Enter the cheque number, bank reference or UPI id" });

export type PaymentFormInput = z.input<typeof paymentSchema>;
export type PaymentValues = z.output<typeof paymentSchema>;

export function paymentToBody({ amount, ...rest }: PaymentValues): CreatePaymentBody {
  return { ...rest, amountMinor: amount };
}

export const supplierTermsSchema = z.object({
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^(\d{2}[A-Z0-9]{13})?$/, "A GSTIN has 15 characters, starting with 2 digits")
    .transform((v) => v || null),
  drugLicenceNumber: orNull(200),
  paymentTermsDays: z
    .string()
    .trim()
    .regex(/^(\d{1,3})?$/, "Enter 0 to 365")
    .transform((v) => (v === "" ? null : Number(v)))
    .refine((v) => v === null || v <= 365, "Enter 0 to 365"),
});

export type SupplierTermsInput = z.input<typeof supplierTermsSchema>;
export type SupplierTermsValues = z.output<typeof supplierTermsSchema>;

// ---- Pricing and allergy rules, the same as the API's ----------------------

// A line priced from the medicine master: tax is rounded per line, as the API does.
export function linePrice(quantity: number, priceMinor: number, taxPercent: number) {
  const grossMinor = quantity * priceMinor;
  const taxMinor = Math.round((grossMinor * taxPercent) / 100);
  return { grossMinor, taxMinor, totalMinor: grossMinor + taxMinor };
}

export function sumPrices(lines: { grossMinor: number; taxMinor: number; totalMinor: number }[]) {
  return lines.reduce(
    (sum, l) => ({ grossMinor: sum.grossMinor + l.grossMinor, taxMinor: sum.taxMinor + l.taxMinor, totalMinor: sum.totalMinor + l.totalMinor }),
    { grossMinor: 0, taxMinor: 0, totalMinor: 0 },
  );
}

// The patient's allergies found in the medicine's brand or generic name (case-insensitive).
export function allergyMatches(allergies: readonly string[], medicine: { name: string; genericName?: string | null }) {
  const names = [medicine.name, medicine.genericName ?? ""].map((n) => n.toLowerCase());
  return allergies.map((a) => a.trim()).filter((a) => a !== "" && names.some((n) => n.includes(a.toLowerCase())));
}

// The returned share of a sale line's total, rounded as the API does.
export function refundPreviewMinor(lineTotalMinor: number, lineQuantity: number, quantity: number) {
  if (lineQuantity <= 0 || quantity <= 0) return 0;
  return Math.round((lineTotalMinor * quantity) / lineQuantity);
}

// Batches that can be issued, first expiry first: in stock and not expired.
export function issuableBatches<B extends { quantity: number; expiryDate: string; isExpired?: boolean }>(batches: readonly B[]) {
  return batches.filter((b) => b.quantity > 0 && !b.isExpired).sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
}

const overrideReason = text(300);

// ---- Dispense --------------------------------------------------------------
// One prescription line as the form holds it. Only lines with `include` are sent. A medicine other
// than the prescribed one needs a reason.

export function isSubstitution(line: { prescribedMedicineId: string | null; medicineId: string }) {
  return Boolean(line.prescribedMedicineId && line.medicineId && line.medicineId !== line.prescribedMedicineId);
}

export const dispenseLineSchema = z
  .object({
    include: z.boolean(),
    prescriptionItemId: z.string(),
    prescribedMedicineId: z.string().nullable(),
    medicineId: z.string(),
    batchId: z.string(),
    quantity: z.string().trim(),
    // The total the doctor wrote, when more than is being given now (the balance is kept for later).
    prescribedQuantity: z.string().trim().optional(),
    substitutionReason: text(200),
  })
  .superRefine((line, ctx) => {
    if (!line.include) return;
    if (line.prescribedQuantity && !isQuantity(line.prescribedQuantity, MAX_QUANTITY)) {
      ctx.addIssue({ code: "custom", path: ["prescribedQuantity"], message: "Enter a whole number or leave empty" });
    }
    if (!line.medicineId) ctx.addIssue({ code: "custom", path: ["medicineId"], message: "Choose the medicine to give" });
    if (!line.batchId) ctx.addIssue({ code: "custom", path: ["batchId"], message: "Choose a batch" });
    if (!isQuantity(line.quantity, MAX_QUANTITY)) {
      ctx.addIssue({ code: "custom", path: ["quantity"], message: `Enter a whole number, 1 to ${MAX_QUANTITY}` });
    }
    if (isSubstitution(line) && !line.substitutionReason) {
      ctx.addIssue({ code: "custom", path: ["substitutionReason"], message: "Give the reason for giving a different medicine" });
    }
  });

export const dispenseFormSchema = z.object({
  note: text(300),
  allergyOverrideReason: overrideReason,
  safetyOverrideReason: overrideReason.optional(),
  // Recorded in the controlled-drug register for scheduled medicines. Left empty, the API uses the
  // visit doctor's staff record.
  prescriberName: text(120),
  prescriberRegistrationNumber: text(60),
  items: z.array(dispenseLineSchema).refine((items) => items.some((i) => i.include), "Choose at least one medicine to dispense"),
});

export type DispenseLineValues = z.infer<typeof dispenseLineSchema>;
export type DispenseFormValues = z.infer<typeof dispenseFormSchema>;

export function dispenseFormToBody(values: DispenseFormValues, visit: { visitId: string; patientId: string }): DispenseBody {
  return {
    visitId: visit.visitId,
    patientId: visit.patientId,
    note: values.note || null,
    allergyOverrideReason: values.allergyOverrideReason || null,
    prescriberName: values.prescriberName || null,
    prescriberRegistrationNumber: values.prescriberRegistrationNumber || null,
    items: values.items
      .filter((i) => i.include)
      .map((i) => ({
        prescriptionItemId: i.prescriptionItemId,
        medicineId: i.medicineId,
        batchId: i.batchId,
        quantity: Number(i.quantity),
        substitutionReason: isSubstitution(i) ? i.substitutionReason : null,
        prescribedQuantity: i.prescribedQuantity && Number(i.prescribedQuantity) > Number(i.quantity) ? Number(i.prescribedQuantity) : null,
      })),
    safetyOverrideReason: values.safetyOverrideReason || null,
  };
}

// ---- Counter sale ----------------------------------------------------------

// A discount typed as a percentage or an amount; empty means none.
export const discountMode = z.enum(["PERCENT", "AMOUNT"]);
export type DiscountMode = z.infer<typeof discountMode>;

const discountValue = z.string().trim().max(12).optional();

function checkDiscount(v: { discountMode?: DiscountMode; discountValue?: string }, ctx: z.RefinementCtx, path: "discountValue" | "billDiscountValue") {
  if (!v.discountValue) return;
  const ok = v.discountMode === "AMOUNT" ? parseMoneyToMinor(v.discountValue) !== null : /^\d{1,3}$/.test(v.discountValue) && Number(v.discountValue) >= 1 && Number(v.discountValue) <= 100;
  if (!ok) ctx.addIssue({ code: "custom", path: [path], message: v.discountMode === "AMOUNT" ? "Enter an amount like 5 or 5.50" : "Enter a whole percentage, 1 to 100" });
}

// The body fields for a typed discount; nothing when empty.
export function discountBody(mode: DiscountMode | undefined, value: string | undefined): { discountPercent?: number; discountMinor?: number } {
  if (!value) return {};
  if (mode === "AMOUNT") return { discountMinor: parseMoneyToMinor(value) ?? 0 };
  return { discountPercent: Number(value) };
}

// A line's discount in paise, as the API works it out (the percentage is rounded to the paisa).
export function discountMinorOf(grossMinor: number, mode: DiscountMode | undefined, value: string | undefined) {
  const d = discountBody(mode, value);
  const wanted = d.discountPercent ? Math.round((grossMinor * d.discountPercent) / 100) : (d.discountMinor ?? 0);
  return Math.min(Math.max(wanted, 0), grossMinor);
}

// Prices a whole sale like the API: line discounts, then the whole-bill discount shared over the
// lines by value, then GST on what is left. All whole paise.
export function priceSaleClient(lines: { grossMinor: number; lineDiscountMinor: number; taxPercent: number }[], billDiscountMinorWanted: number) {
  const after = lines.map((l) => l.grossMinor - l.lineDiscountMinor);
  const sum = after.reduce((a, b) => a + b, 0);
  const billDiscountMinor = Math.min(Math.max(billDiscountMinorWanted, 0), sum);
  const lastIndex = after.reduce((last, w, i) => (w > 0 ? i : last), 0);
  let given = 0;
  const shares = after.map((w, i) => {
    if (sum === 0 || billDiscountMinor === 0) return 0;
    if (i === lastIndex) return billDiscountMinor - given;
    const part = Math.floor((billDiscountMinor * w) / sum);
    given += part;
    return part;
  });
  const priced = lines.map((l, i) => {
    const taxable = after[i]! - shares[i]!;
    const taxMinor = Math.round((taxable * l.taxPercent) / 100);
    return { taxMinor, totalMinor: taxable + taxMinor };
  });
  const grossMinor = lines.reduce((a, l) => a + l.grossMinor, 0);
  const lineDiscountMinor = lines.reduce((a, l) => a + l.lineDiscountMinor, 0);
  const taxMinor = priced.reduce((a, l) => a + l.taxMinor, 0);
  const totalMinor = priced.reduce((a, l) => a + l.totalMinor, 0);
  return { grossMinor, discountMinor: lineDiscountMinor + billDiscountMinor, billDiscountMinor, taxMinor, totalMinor, roundedMinor: Math.round(totalMinor / 100) * 100, lines: priced };
}

export const saleLineSchema = z
  .object({
    medicineId: z.string().min(1, "Choose a medicine"),
    // Empty: the API allocates by earliest expiry.
    batchId: z.string(),
    batchOverrideReason: text(300),
    quantity: z
      .string()
      .trim()
      .refine((v) => isQuantity(v, MAX_QUANTITY), `Enter a whole number, 1 to ${MAX_QUANTITY}`),
    discountMode: discountMode.optional(),
    discountValue,
  })
  .superRefine((v, ctx) => checkDiscount(v, ctx, "discountValue"));

export const saleFormSchema = z.object({
  patientId: z.string(),
  note: text(300),
  allergyOverrideReason: overrideReason,
  // A discount on the whole sale, and why (needed when there is a discount).
  billDiscountMode: discountMode.optional(),
  billDiscountValue: discountValue,
  discountReason: text(200).optional(),
  // Needed when a scheduled (H, H1, X, NDPS) medicine is sold; the API refuses it otherwise.
  prescriberName: text(120).optional(),
  prescriberRegistrationNumber: text(60).optional(),
  items: z.array(saleLineSchema).min(1, "Add at least one medicine"),
}).superRefine((v, ctx) => {
  checkDiscount({ discountMode: v.billDiscountMode, discountValue: v.billDiscountValue }, ctx, "billDiscountValue");
  const anyDiscount = Boolean(v.billDiscountValue) || v.items.some((i) => i.discountValue);
  if (anyDiscount && !v.discountReason) ctx.addIssue({ code: "custom", path: ["discountReason"], message: "Give the reason for the discount" });
});

export type SaleFormValues = z.infer<typeof saleFormSchema>;

// Sent only when filled in, so sales of unscheduled medicines stay as they were.
function prescriber(values: { prescriberName?: string; prescriberRegistrationNumber?: string }) {
  return values.prescriberName || values.prescriberRegistrationNumber
    ? { prescriberName: values.prescriberName || null, prescriberRegistrationNumber: values.prescriberRegistrationNumber || null }
    : {};
}

export function saleFormToBody(values: SaleFormValues): SaleBody {
  return {
    patientId: values.patientId || null,
    note: values.note || null,
    allergyOverrideReason: values.allergyOverrideReason || null,
    ...prescriber(values),
    ...(values.billDiscountValue
      ? (() => {
          const d = discountBody(values.billDiscountMode, values.billDiscountValue);
          return { billDiscountPercent: d.discountPercent, billDiscountMinor: d.discountMinor, discountReason: values.discountReason || null };
        })()
      : values.items.some((i) => i.discountValue)
        ? { discountReason: values.discountReason || null }
        : {}),
    items: values.items.map((i) => ({
      medicineId: i.medicineId,
      batchId: i.batchId || null,
      batchOverrideReason: i.batchId && i.batchOverrideReason ? i.batchOverrideReason : null,
      quantity: Number(i.quantity),
      ...discountBody(i.discountMode, i.discountValue),
    })),
  };
}

// ---- Return against a sale -------------------------------------------------
// Every sale line is listed; an empty or 0 quantity leaves it out. `returnable` is what can still go back.

export const returnLineSchema = z
  .object({
    saleLineId: z.string(),
    medicineId: z.string(),
    batchId: z.string(),
    returnable: z.number(),
    quantity: z.string().trim(),
  })
  .superRefine((line, ctx) => {
    if (line.quantity === "") return;
    if (!WHOLE.test(line.quantity)) {
      ctx.addIssue({ code: "custom", path: ["quantity"], message: "Enter a whole number" });
    } else if (Number(line.quantity) > line.returnable) {
      ctx.addIssue({ code: "custom", path: ["quantity"], message: `At most ${line.returnable} can be returned` });
    }
  });

export const returnFormSchema = z.object({
  reason: required(300, "Give the reason for the return"),
  // How the cashier pays the refund out; the credit note shows it.
  refundMode: z.enum(["CASH", "UPI", "CARD", "CHEQUE"]).optional(),
  items: z
    .array(returnLineSchema)
    .refine((items) => items.some((i) => Number(i.quantity) > 0), "Enter how many to return for at least one medicine"),
});

export type ReturnFormValues = z.infer<typeof returnFormSchema>;

export function returnFormToBody(values: ReturnFormValues, saleId: string): ReturnBody {
  return {
    saleId,
    reason: values.reason,
    refundMode: values.refundMode ?? null,
    items: values.items
      .filter((i) => Number(i.quantity) > 0)
      .map((i) => ({ saleLineId: i.saleLineId || null, medicineId: i.medicineId, batchId: i.batchId, quantity: Number(i.quantity) })),
  };
}

// ---- Ward indent -----------------------------------------------------------
// The ward asks for each medicine once, by quantity. The pharmacist then gives up to what was
// asked for on each line (0 skips it); the API picks the batches, first expiry first.

export const indentLineSchema = z.object({
  medicineId: z.string().min(1, "Choose a medicine"),
  quantity: wholeNumber(1, 10_000, "Enter 1 to 10000"),
  note: orNull(200),
});

export const indentFormSchema = z.object({
  note: orNull(300),
  lines: z
    .array(indentLineSchema)
    .min(1, "Add at least one medicine")
    .max(50, "Up to 50 medicines on one indent")
    .refine((lines) => new Set(lines.map((l) => l.medicineId)).size === lines.length, "Each medicine once; change its quantity instead"),
});

export type IndentFormInput = z.input<typeof indentFormSchema>;
export type IndentFormValues = z.output<typeof indentFormSchema>;

export function indentFormToBody(values: IndentFormValues, admissionId: string): CreateIndentBody {
  return { admissionId, note: values.note, lines: values.lines };
}

export const indentDispenseLineSchema = z
  .object({
    indentLineId: z.string(),
    asked: z.number(),
    quantity: z.string().trim(),
  })
  .superRefine((line, ctx) => {
    if (line.quantity === "") return;
    if (!WHOLE.test(line.quantity)) ctx.addIssue({ code: "custom", path: ["quantity"], message: "Enter a whole number" });
    else if (Number(line.quantity) > line.asked) ctx.addIssue({ code: "custom", path: ["quantity"], message: `At most ${line.asked}, as the ward asked` });
  });

export const indentDispenseSchema = z.object({
  note: text(300),
  allergyOverrideReason: overrideReason,
  prescriberName: text(120).optional(),
  prescriberRegistrationNumber: text(60).optional(),
  lines: z.array(indentDispenseLineSchema).refine((lines) => lines.some((l) => Number(l.quantity) > 0), "Enter how many to give for at least one medicine"),
});

export type IndentDispenseValues = z.infer<typeof indentDispenseSchema>;

export function indentDispenseToBody(values: IndentDispenseValues, version: number): DispenseIndentBody {
  return {
    version,
    note: values.note || null,
    allergyOverrideReason: values.allergyOverrideReason || null,
    ...prescriber(values),
    items: values.lines.filter((l) => Number(l.quantity) > 0).map((l) => ({ indentLineId: l.indentLineId, quantity: Number(l.quantity) })),
  };
}

export const cancelIndentSchema = z.object({ reason: required(300, "Give the reason to withdraw it") });
export type CancelIndentValues = z.infer<typeof cancelIndentSchema>;

// A line with no batch chosen takes its medicine's first-to-expire batch. Derived when the form is
// read (and when it is checked), never copied into form state.
export function firstBatchId(line: { batchId: string; medicineId: string }, batches: readonly { id: string; quantity: number; expiryDate: string; isExpired?: boolean }[] | undefined) {
  return line.batchId || (batches ? (issuableBatches(batches)[0]?.id ?? "") : "");
}

export function withFirstBatches<V extends { items: { batchId: string; medicineId: string }[] }>(
  values: V,
  batchesOf: (medicineId: string) => readonly { id: string; quantity: number; expiryDate: string; isExpired?: boolean }[] | undefined,
): V {
  return { ...values, items: values.items.map((line) => ({ ...line, batchId: firstBatchId(line, batchesOf(line.medicineId)) })) };
}

// ---- Wastage witness -------------------------------------------------------

export function needsWitness(kind: string) {
  return kind === "WASTAGE";
}

// ---- Return to the supplier ------------------------------------------------
// Every expired or near-expiry batch is listed; an empty or 0 quantity leaves it out.

export const supplierReturnLineSchema = z
  .object({ batchId: z.string(), available: z.number(), quantity: z.string().trim() })
  .superRefine((line, ctx) => {
    if (line.quantity === "") return;
    if (!WHOLE.test(line.quantity)) ctx.addIssue({ code: "custom", path: ["quantity"], message: "Enter a whole number" });
    else if (Number(line.quantity) > line.available) ctx.addIssue({ code: "custom", path: ["quantity"], message: `At most ${line.available}, what is in stock` });
  });

export const supplierReturnSchema = z.object({
  supplierId: z.string().min(1, "Choose the supplier"),
  reason: required(300, "Give the reason, like Expired or Near expiry"),
  note: orNull(300),
  lines: z
    .array(supplierReturnLineSchema)
    .refine((lines) => lines.some((l) => Number(l.quantity) > 0), "Enter how many to return for at least one batch")
    .refine((lines) => lines.filter((l) => Number(l.quantity) > 0).length <= 100, "Up to 100 batches on one return"),
});

export type SupplierReturnFormInput = z.input<typeof supplierReturnSchema>;
export type SupplierReturnValues = z.output<typeof supplierReturnSchema>;

export function supplierReturnToBody(values: SupplierReturnValues): CreateSupplierReturnBody {
  return {
    supplierId: values.supplierId,
    reason: values.reason,
    note: values.note,
    lines: values.lines.filter((l) => Number(l.quantity) > 0).map((l) => ({ batchId: l.batchId, quantity: Number(l.quantity) })),
  };
}

// The credit cannot be more than the return's value at cost (the API refuses CREDIT_OVER_VALUE).
export const supplierCreditSchema = (valueMinor: number) =>
  z.object({
    credit: rupees(true, valueMinor),
    creditNoteNumber: orNull(50),
  });

type SupplierCreditSchema = ReturnType<typeof supplierCreditSchema>;

export type SupplierCreditInput = z.input<SupplierCreditSchema>;
export type SupplierCreditValues = z.output<SupplierCreditSchema>;

export function supplierCreditToBody(values: SupplierCreditValues, version: number): CreditSupplierReturnBody {
  return { version, creditAmountMinor: values.credit, creditNoteNumber: values.creditNoteNumber };
}

// Money received on a sale on account: how much, in which mode, with a reference for UPI, card or cheque.
export const settleCreditSchema = (outstandingMinor: number) =>
  z.object({
    amount: rupees(false, outstandingMinor),
    mode: z.enum(["CASH", "UPI", "CARD", "CHEQUE"]),
    reference: text(60),
  });
type SettleCreditSchema = ReturnType<typeof settleCreditSchema>;
export type SettleCreditInput = z.input<SettleCreditSchema>;
export type SettleCreditValues = z.output<SettleCreditSchema>;

export function settleCreditToBody(values: SettleCreditValues, version: number) {
  return { version, payments: [{ mode: values.mode, amountMinor: values.amount, reference: values.reference || null }] };
}

// HSN-wise GST summary for the pharmacy invoice, from the lines as sold (HSN, rate and tax are
// stored on each line). Intra-state: each row's tax is split into CGST and SGST, the odd paisa
// to CGST, so the halves always add up to the tax charged.
export function hsnSummary(lines: readonly { hsnCode: string | null; taxPercent: number; quantity: number; unitPriceMinor: number; taxMinor: number }[]) {
  const rows = new Map<string, { hsnCode: string | null; taxPercent: number; taxableMinor: number; taxMinor: number }>();
  for (const l of lines) {
    const key = `${l.hsnCode ?? ""}|${l.taxPercent}`;
    const row = rows.get(key) ?? { hsnCode: l.hsnCode, taxPercent: l.taxPercent, taxableMinor: 0, taxMinor: 0 };
    row.taxableMinor += l.quantity * l.unitPriceMinor;
    row.taxMinor += l.taxMinor;
    rows.set(key, row);
  }
  return [...rows.values()]
    .sort((a, b) => Number(a.hsnCode === null) - Number(b.hsnCode === null) || (a.hsnCode ?? "").localeCompare(b.hsnCode ?? "") || a.taxPercent - b.taxPercent)
    .map((r) => {
      const cgstMinor = Math.ceil(r.taxMinor / 2);
      return { ...r, cgstMinor, sgstMinor: r.taxMinor - cgstMinor };
    });
}

// ---- Counter settings -------------------------------------------------------

export const pharmacySettingsSchema = z.object({
  maxDiscountPercent: z.string().trim().refine((v) => /^\d{1,3}$/.test(v) && Number(v) <= 100, "Enter a whole percentage, 0 to 100"),
  invoiceTerms: text(500),
  priceSource: z.enum(["MEDICINE_PRICE", "BATCH_MRP"]),
  mrpIncludesGst: z.boolean(),
  marginFloorPercent: z.string().trim().refine((v) => /^\d{1,3}$/.test(v) && Number(v) <= 100, "Enter a whole percentage, 0 to 100"),
  maxRefills: z.string().trim().refine((v) => /^\d{1,2}$/.test(v) && Number(v) <= 12, "Enter a whole number, 0 to 12"),
});

export type PharmacySettingsValues = z.infer<typeof pharmacySettingsSchema>;
