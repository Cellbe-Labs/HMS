"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Controller, useFieldArray, useForm, useWatch } from "react-hook-form";
import { Alert } from "@/shared/components/alert";
import { Button, buttonClass } from "@/shared/components/button";
import { Field, Input } from "@/shared/components/field";
import { DatePicker } from "@/shared/components/date-picker";
import { PageHeader } from "@/shared/components/page-header";
import { ApiError } from "@/shared/lib/api-client";
import { applyApiErrors } from "@/shared/lib/forms";
import { formatMoney, minorToInput } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { useCreatePurchase } from "../hooks/use-pharmacy";
import { usePurchaseOrder } from "../hooks/use-procurement";
import { MedicinePicker, SupplierPicker } from "./pickers";
import { StoreSelect } from "./store-select";
import { purchaseFormToBody, purchaseLinePrice, purchaseSchema, purchaseTotalMinor, type PurchaseFormInput, type PurchaseValues } from "../schemas/pharmacy-schemas";

const EMPTY_LINE = { medicineId: "", batchNumber: "", expiryDate: "", quantity: "", freeQuantity: "", unitCost: "", mrp: "", discount: "", taxPercent: "" };

// Medicines delivered by a supplier, received into pharmacy stock batch by batch, with the
// supplier's invoice details (tax, discount, free units, freight). With `orderId` the lines start
// from what is still to come on that purchase order.
export function ReceiveMedicinesPage({ orderId }: { orderId?: string }) {
  const router = useRouter();
  const { hospital } = useSessionInfo();
  const receive = useCreatePurchase();
  const order = usePurchaseOrder(orderId ?? "");
  const [formError, setFormError] = useState<string | null>(null);
  const [mismatch, setMismatch] = useState<string | null>(null);
  const fromOrder = orderId && order.data ? order.data : null;

  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<PurchaseFormInput, unknown, PurchaseValues>({
    resolver: zodResolver(purchaseSchema),
    values: {
      supplierId: fromOrder?.supplierId ?? "",
      supplierInvoiceNumber: "",
      invoiceDate: "",
      note: "",
      purchaseOrderId: fromOrder?.id ?? "",
      storeId: "",
      freight: "",
      invoiceTotal: "",
      lines: fromOrder
        ? fromOrder.lines
            .filter((l) => l.quantity > l.receivedQuantity)
            .map((l) => ({ ...EMPTY_LINE, medicineId: l.medicineId, quantity: String(l.quantity - l.receivedQuantity), unitCost: minorToInput(l.expectedRateMinor) }))
        : [EMPTY_LINE],
    },
    resetOptions: { keepDirtyValues: true },
  });
  const lines = useFieldArray({ control, name: "lines" });
  const watched = useWatch({ control, name: "lines" });
  const freight = useWatch({ control, name: "freight" });
  const invoiceTotal = useWatch({ control, name: "invoiceTotal" });
  const total = purchaseTotalMinor(watched ?? [], freight ?? "");

  const submit = (accept: boolean) =>
    handleSubmit((values) => {
      setFormError(null);
      receive.mutate(purchaseFormToBody(values, accept), {
        onSuccess: (purchase) => {
          toast(`${purchase.purchaseNumber} received into stock`);
          router.push(`/pharmacy/purchases/${purchase.id}`);
        },
        onError: (error) => {
          if (error instanceof ApiError && error.code === "INVOICE_MISMATCH") return setMismatch(error.message);
          const lineFields = values.lines.flatMap((_l, i) => ["medicineId", "batchNumber", "expiryDate", "quantity"].map((f) => `lines.${i}.${f}`));
          setFormError(applyApiErrors(error, setError, ["supplierId", "supplierInvoiceNumber", "invoiceDate", "note", ...lineFields]));
        },
      });
    });

  return (
    <>
      <PageHeader title="Receive medicines" description={fromOrder ? `Against order ${fromOrder.orderNumber}` : "A number (GRN) is given when you save"} />
      <form onSubmit={(e) => { setMismatch(null); void submit(false)(e); }} noValidate className="flex flex-col gap-6 rounded-md border border-border bg-surface p-4 sm:p-6">
        {formError && (
          <Alert tone="critical" title="Not received">
            {formError}
          </Alert>
        )}
        {mismatch && (
          <Alert tone="warning" title="Invoice total does not match">
            {mismatch}{" "}
            <button type="button" className="font-semibold underline" onClick={(e) => { setMismatch(null); void submit(true)(e); }}>
              Accept the difference and receive
            </button>
          </Alert>
        )}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Supplier" htmlFor="grn-supplier" required error={errors.supplierId?.message} className="lg:col-span-2">
            <Controller control={control} name="supplierId" render={({ field }) => <SupplierPicker id="grn-supplier" invalid={!!errors.supplierId} selectedLabel={fromOrder?.supplierName} disabled={!!fromOrder} {...field} />} />
          </Field>
          <Field label="Supplier invoice number" htmlFor="grn-invoice" error={errors.supplierInvoiceNumber?.message}>
            <Input id="grn-invoice" className="font-mono" invalid={!!errors.supplierInvoiceNumber} {...register("supplierInvoiceNumber")} />
          </Field>
          <Field label="Invoice date" htmlFor="grn-date" error={errors.invoiceDate?.message}>
            <DatePicker id="grn-date" invalid={!!errors.invoiceDate} {...register("invoiceDate")} />
          </Field>
          <Controller
            control={control}
            name="storeId"
            render={({ field }) => (
              <StoreSelect id="grn-store" label="Receive into" hint="Main store when not chosen" value={field.value ?? ""} onChange={field.onChange} emptyLabel="Main store" />
            )}
          />
        </div>

        <fieldset className="flex flex-col gap-3">
          <legend className="text-section-title">Medicines received</legend>
          {errors.lines?.root?.message && <p className="text-label font-medium text-critical">{errors.lines.root.message}</p>}
          {errors.lines?.message && <p className="text-label font-medium text-critical">{errors.lines.message}</p>}
          {lines.fields.map((field, index) => {
            const e = errors.lines?.[index];
            const lineTotal = watched?.[index] ? purchaseLinePrice(watched[index]) : 0;
            return (
              <div key={field.id} className="flex flex-col gap-3 rounded-md border border-border bg-ground p-3">
                <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_0.8fr_0.8fr]">
                  <Field label="Medicine" htmlFor={`l-${index}-medicine`} required error={e?.medicineId?.message}>
                    <Controller
                      control={control}
                      name={`lines.${index}.medicineId`}
                      render={({ field: f }) => <MedicinePicker id={`l-${index}-medicine`} invalid={!!e?.medicineId} selectedLabel={fromOrder?.lines.find((l) => l.medicineId === f.value)?.medicineName} {...f} />}
                    />
                  </Field>
                  <Field label="Batch" htmlFor={`l-${index}-batch`} required error={e?.batchNumber?.message}>
                    <Input id={`l-${index}-batch`} className="font-mono" invalid={!!e?.batchNumber} {...register(`lines.${index}.batchNumber`)} />
                  </Field>
                  <Field label="Expiry" htmlFor={`l-${index}-expiry`} required error={e?.expiryDate?.message}>
                    <DatePicker id={`l-${index}-expiry`} invalid={!!e?.expiryDate} {...register(`lines.${index}.expiryDate`)} />
                  </Field>
                  <Field label="Quantity" htmlFor={`l-${index}-qty`} required error={e?.quantity?.message}>
                    <Input id={`l-${index}-qty`} inputMode="numeric" className="font-mono" invalid={!!e?.quantity} {...register(`lines.${index}.quantity`)} />
                  </Field>
                  <Field label="Free units" htmlFor={`l-${index}-free`} hint="Scheme" error={e?.freeQuantity?.message}>
                    <Input id={`l-${index}-free`} inputMode="numeric" className="font-mono" invalid={!!e?.freeQuantity} {...register(`lines.${index}.freeQuantity`)} />
                  </Field>
                </div>
                <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_0.8fr_1fr_auto]">
                  <Field label="Unit cost (₹)" htmlFor={`l-${index}-cost`} required error={e?.unitCost?.message}>
                    <Input id={`l-${index}-cost`} inputMode="decimal" className="font-mono" invalid={!!e?.unitCost} {...register(`lines.${index}.unitCost`)} />
                  </Field>
                  <Field label="MRP (₹)" htmlFor={`l-${index}-mrp`} error={e?.mrp?.message}>
                    <Input id={`l-${index}-mrp`} inputMode="decimal" className="font-mono" invalid={!!e?.mrp} {...register(`lines.${index}.mrp`)} />
                  </Field>
                  <Field label="Discount (₹)" htmlFor={`l-${index}-disc`} error={e?.discount?.message}>
                    <Input id={`l-${index}-disc`} inputMode="decimal" className="font-mono" invalid={!!e?.discount} {...register(`lines.${index}.discount`)} />
                  </Field>
                  <Field label="GST (%)" htmlFor={`l-${index}-tax`} error={e?.taxPercent?.message}>
                    <Input id={`l-${index}-tax`} inputMode="numeric" className="font-mono" invalid={!!e?.taxPercent} {...register(`lines.${index}.taxPercent`)} />
                  </Field>
                  <div className="flex h-full flex-col justify-end">
                    <span className="text-label text-ink-muted">Line total</span>
                    <span className="font-mono">{formatMoney(lineTotal, hospital.currency)}</span>
                  </div>
                  <div className="flex h-full items-end">
                    <Button variant="ghost" size="sm" disabled={lines.fields.length === 1} onClick={() => lines.remove(index)} aria-label={`Remove line ${index + 1}`}>
                      <Trash2 size={16} aria-hidden /> Remove
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
          <Button variant="secondary" size="sm" className="self-start" onClick={() => lines.append(EMPTY_LINE)}>
            <Plus size={16} aria-hidden /> Add another medicine
          </Button>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Freight (₹)" htmlFor="grn-freight" error={errors.freight?.message}>
            <Input id="grn-freight" inputMode="decimal" className="font-mono" invalid={!!errors.freight} {...register("freight")} />
          </Field>
          <Field label="Invoice total (₹)" htmlFor="grn-invoice-total" hint="As printed on the supplier's invoice, to check" error={errors.invoiceTotal?.message}>
            <Input id="grn-invoice-total" inputMode="decimal" className="font-mono" invalid={!!errors.invoiceTotal} {...register("invoiceTotal")} />
          </Field>
          <div className="flex flex-col justify-end">
            <span className="text-label text-ink-muted">Total with GST{invoiceTotal ? " (computed)" : ""}</span>
            <span className="font-mono text-section-title text-ink">{formatMoney(total, hospital.currency)}</span>
          </div>
        </div>

        <Field label="Note (optional)" htmlFor="grn-note" error={errors.note?.message}>
          <Input id="grn-note" invalid={!!errors.note} {...register("note")} />
        </Field>

        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={receive.isPending}>
            {receive.isPending ? "Receiving…" : "Receive into stock"}
          </Button>
          <Link href="/pharmacy/purchases" className={buttonClass("secondary")}>
            Cancel
          </Link>
        </div>
      </form>
    </>
  );
}
