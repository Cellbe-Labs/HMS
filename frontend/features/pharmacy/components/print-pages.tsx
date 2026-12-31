"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { useHospital } from "@/features/settings";
import { Alert } from "@/shared/components/alert";
import { Button, buttonClass } from "@/shared/components/button";
import { Checkbox, Field, Input, Select, Textarea } from "@/shared/components/field";
import { usePermission } from "@/shared/hooks/use-permission";
import { PageHeader } from "@/shared/components/page-header";
import { PrintLayout } from "@/shared/components/print-layout";
import { QrCode } from "@/shared/components/qr-code";
import { PageSkeleton } from "@/shared/components/skeleton";
import { amountInWords } from "@/shared/lib/amount-in-words";
import { ApiError } from "@/shared/lib/api-client";
import { formatDateTime, formatMoney } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { saleErrorOf } from "../api/pharmacy-api";
import { useIndent, usePharmacySettings, useReturnNote, useSavePharmacySettings } from "../hooks/use-pharmacy";
import { pharmacySettingsSchema, type PharmacySettingsValues } from "../schemas/pharmacy-schemas";
import { PAYMENT_MODES, type PharmacySettings } from "../types";

const cell = "border border-black/40 px-1.5 py-1";
const num = `${cell} text-right font-mono whitespace-nowrap`;

// Opens the browser's print dialog once when the page was reached with ?print=1 (after a return).
function useAutoPrint(ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    if (new URLSearchParams(window.location.search).get("print") !== "1") return;
    const t = setTimeout(() => window.print(), 300);
    return () => clearTimeout(t);
  }, [ready]);
}

// The credit note for a return: what came back, the refund, and how it was paid out.
export function ReturnNotePage({ returnId }: { returnId: string }) {
  const { hospital: session } = useSessionInfo();
  const note = useReturnNote(returnId);
  const hospital = useHospital();
  useAutoPrint(note.isSuccess && hospital.isSuccess);

  if (note.isPending || hospital.isPending) return <PageSkeleton />;
  if (note.isError || hospital.isError) {
    const err = note.error ?? hospital.error;
    const missing = err instanceof ApiError && err.status === 404;
    return (
      <Alert tone={missing ? "warning" : "critical"} title={missing ? "Return not found" : "Return could not load"}>
        {missing ? "Go back to Medicine returns and search again." : err?.message}
      </Alert>
    );
  }

  const n = note.data;
  const money = (minor: number) => formatMoney(minor, session.currency);
  const mode = PAYMENT_MODES.find((m) => m.value === n.refundMode)?.label;

  return (
    <PrintLayout
      hospital={hospital.data}
      title="Credit note"
      subtitle={`Return ${n.returnNumber}`}
      backHref={n.saleId ? `/pharmacy/sales/${n.saleId}` : "/pharmacy/returns"}
      backLabel="Back to the sale"
      showDrugLicence
    >
      <div className="flex flex-col gap-4 text-[10pt] leading-normal">
        <div className="grid grid-cols-2 gap-4 text-[9.5pt]">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3">
            <dt className="font-bold">Patient</dt>
            <dd>{n.patientName ?? "Walk-in customer"}</dd>
            {n.uhid && (
              <>
                <dt className="font-bold">MRN</dt>
                <dd className="font-mono">{n.uhid}</dd>
              </>
            )}
          </dl>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3">
            <dt className="font-bold">Credit note</dt>
            <dd className="font-mono">{n.returnNumber}</dd>
            {n.saleNumber && (
              <>
                <dt className="font-bold">Against invoice</dt>
                <dd className="font-mono">{n.saleNumber}</dd>
              </>
            )}
            <dt className="font-bold">Date</dt>
            <dd className="font-mono">{formatDateTime(n.createdAt, session.timezone)}</dd>
          </dl>
        </div>
        <table className="w-full border-collapse text-[9pt]" aria-label="Medicines returned">
          <thead>
            <tr className="text-left">
              <th className={cell}>#</th>
              <th className={cell}>Medicine</th>
              <th className={cell}>Batch</th>
              <th className={`${cell} text-right`}>Qty</th>
              <th className={`${cell} text-right`}>Refund</th>
            </tr>
          </thead>
          <tbody>
            {n.lines.map((l, i) => (
              <tr key={l.id}>
                <td className={`${cell} font-mono`}>{i + 1}</td>
                <td className={cell}>{l.medicineName}</td>
                <td className={`${cell} font-mono`}>{l.batchNumber}</td>
                <td className={num}>{l.quantity}</td>
                <td className={num}>{money(l.refundMinor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <dl className="ml-auto flex min-w-64 flex-col gap-0.5 text-[9.5pt]">
          <div className="flex justify-between gap-6 border-t border-black pt-1 text-[11pt] font-bold">
            <dt>Refund</dt>
            <dd className="font-mono">{money(n.totalMinor)}</dd>
          </div>
          <div className="flex justify-between gap-6">
            <dt>Refunded</dt>
            <dd>{n.refundTo === "RUNNING_BILL" ? "Taken off the running bill" : mode ? `By ${mode}` : "By the cashier"}</dd>
          </div>
        </dl>
        <p className="text-[9pt] font-medium">Amount in words: {amountInWords(n.totalMinor)}</p>
        <p className="text-[9pt]">Reason: {n.reason}</p>
        <div className="flex items-end justify-between gap-4 text-[8.5pt]">
          <span>{n.terms ?? "This credit note is for the medicines listed. Keep it with the original invoice."}</span>
          <QrCode value={`${n.returnNumber}|${(n.totalMinor / 100).toFixed(2)}`} size="18mm" label={`Credit note ${n.returnNumber}, ${money(n.totalMinor)}`} />
        </div>
        <div className="mt-4 flex justify-end text-[9pt]">
          <span className="border-t border-black px-6 pt-1 text-center">Issued by {n.createdByName ?? "pharmacy"}</span>
        </div>
      </div>
    </PrintLayout>
  );
}

// The ward's slip: what the pharmacy sent up for an indent (issue), or what came back (return).
export function IndentSlipPage({ indentId, kind }: { indentId: string; kind: "issue" | "return" }) {
  const { hospital: session } = useSessionInfo();
  const indent = useIndent(indentId);
  const hospital = useHospital();
  useAutoPrint(indent.isSuccess && hospital.isSuccess);

  if (indent.isPending || hospital.isPending) return <PageSkeleton />;
  if (indent.isError || hospital.isError) {
    return (
      <Alert tone="critical" title="Indent could not load">
        {(indent.error ?? hospital.error)?.message}
      </Alert>
    );
  }

  const i = indent.data;
  const isIssue = kind === "issue";
  const lines = i.lines.filter((l) => (isIssue ? l.dispensedQuantity > 0 : l.returnedQuantity > 0));
  const qtyOf = (l: (typeof i.lines)[number]) => (isIssue ? l.dispensedQuantity : l.returnedQuantity);

  return (
    <PrintLayout
      hospital={hospital.data}
      title={isIssue ? "Indent issue slip" : "Indent return slip"}
      subtitle={`Indent ${i.indentNumber}`}
      backHref={`/pharmacy/indents/${i.id}`}
      backLabel="Back to the indent"
      showDrugLicence
    >
      <div className="flex flex-col gap-4 text-[10pt] leading-normal">
        <div className="grid grid-cols-2 gap-4 text-[9.5pt]">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3">
            <dt className="font-bold">Patient</dt>
            <dd>{i.patientName}</dd>
            <dt className="font-bold">MRN</dt>
            <dd className="font-mono">{i.uhid}</dd>
            <dt className="font-bold">Admission</dt>
            <dd className="font-mono">{i.admissionNumber}</dd>
          </dl>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3">
            <dt className="font-bold">Ward and bed</dt>
            <dd>
              {i.wardName}, <span className="font-mono">{i.bedCode}</span>
            </dd>
            <dt className="font-bold">Indent</dt>
            <dd className="font-mono">{i.indentNumber}</dd>
            {isIssue && i.dispensedAt && (
              <>
                <dt className="font-bold">Issued</dt>
                <dd className="font-mono">
                  {formatDateTime(i.dispensedAt, session.timezone)}
                  {i.dispensedByName ? ` by ${i.dispensedByName}` : ""}
                </dd>
              </>
            )}
            {i.saleNumber && (
              <>
                <dt className="font-bold">Sale</dt>
                <dd className="font-mono">{i.saleNumber}</dd>
              </>
            )}
          </dl>
        </div>
        {i.allergies.length > 0 && <p className="border border-black px-2 py-1 text-[9pt] font-bold">Allergies: {i.allergies.join(", ")}</p>}
        <table className="w-full border-collapse text-[9.5pt]" aria-label={isIssue ? "Medicines issued" : "Medicines returned"}>
          <thead>
            <tr className="text-left">
              <th className={cell}>#</th>
              <th className={cell}>Medicine</th>
              <th className={`${cell} text-right`}>Asked</th>
              <th className={`${cell} text-right`}>{isIssue ? "Issued" : "Returned"}</th>
              <th className={cell}>Received by (ward)</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l, idx) => (
              <tr key={l.id}>
                <td className={`${cell} font-mono`}>{idx + 1}</td>
                <td className={cell}>
                  {l.medicineName}
                  <span className="block text-[8pt]">{[l.strength, l.form].filter(Boolean).join(" · ")}</span>
                </td>
                <td className={num}>{l.quantity}</td>
                <td className={num}>
                  {qtyOf(l)} {l.unit}
                </td>
                <td className={cell} />
              </tr>
            ))}
            {lines.length === 0 && (
              <tr>
                <td className={cell} colSpan={5}>
                  {isIssue ? "Nothing has been issued on this indent yet." : "Nothing has been returned on this indent."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
        <div className="mt-8 flex items-end justify-between text-[9pt]">
          <span className="border-t border-black px-6 pt-1 text-center">Pharmacist</span>
          <span className="border-t border-black px-6 pt-1 text-center">{isIssue ? "Ward nurse (receiving)" : "Ward nurse (sending back)"}</span>
        </div>
      </div>
    </PrintLayout>
  );
}

// The most a pharmacist may take off a sale without an override, and the terms printed on invoices.
export function PharmacySettingsPage() {
  const settings = usePharmacySettings();
  if (settings.isPending) return <PageSkeleton />;
  if (settings.isError) {
    return (
      <Alert tone="critical" title="Settings could not load">
        {settings.error.message}
      </Alert>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Counter settings" description="The discount limit for pharmacists and the terms printed on invoices, receipts and credit notes." />
      <SettingsForm key={settings.data.version} initial={settings.data} />
    </div>
  );
}

function SettingsForm({ initial }: { initial: PharmacySettings }) {
  const save = useSavePharmacySettings();
  // The price source, GST and margin floor need the pricing permission; others see them read-only.
  const canPrice = usePermission("pharmacy.pricing.manage");
  const [formError, setFormError] = useState<{ title: string; message: string } | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<PharmacySettingsValues>({
    resolver: zodResolver(pharmacySettingsSchema),
    defaultValues: {
      maxDiscountPercent: String(initial.maxDiscountPercent),
      invoiceTerms: initial.invoiceTerms ?? "",
      priceSource: initial.priceSource,
      mrpIncludesGst: initial.mrpIncludesGst,
      marginFloorPercent: String(initial.marginFloorPercent),
      maxRefills: String(initial.maxRefills),
    },
  });
  const onSubmit = handleSubmit((values) => {
    setFormError(null);
    save.mutate(
      // A never-saved row is version 0; the API creates it then.
      {
        maxDiscountPercent: Number(values.maxDiscountPercent),
        invoiceTerms: values.invoiceTerms || null,
        maxRefills: Number(values.maxRefills),
        ...(canPrice ? { priceSource: values.priceSource, mrpIncludesGst: values.mrpIncludesGst, marginFloorPercent: Number(values.marginFloorPercent) } : {}),
        version: initial.version || 1,
      },
      { onSuccess: () => toast("Counter settings saved"), onError: (error) => setFormError(saleErrorOf(error)) },
    );
  });
  return (
    <form onSubmit={onSubmit} noValidate className="flex max-w-xl flex-col gap-4 rounded-md border border-border bg-surface p-4">
      {formError && (
        <Alert tone="critical" title={formError.title}>
          {formError.message}
        </Alert>
      )}
      <Field
        label="Most a pharmacist may discount (%)"
        htmlFor="settings-max-discount"
        required
        hint="A discount above this needs someone with the override permission."
        error={errors.maxDiscountPercent?.message}
      >
        <Input id="settings-max-discount" inputMode="numeric" className="w-28 font-mono" invalid={!!errors.maxDiscountPercent} {...register("maxDiscountPercent")} />
      </Field>
      <fieldset className="flex flex-col gap-4 border-t border-border pt-4" disabled={!canPrice}>
        <legend className="pr-2 text-caption font-semibold text-ink-muted">Pricing{canPrice ? "" : " (needs the pricing permission to change)"}</legend>
        <Field label="Sell at" htmlFor="settings-price-source" hint="Where a sale takes the unit price from." error={errors.priceSource?.message}>
          <Select id="settings-price-source" {...register("priceSource")}>
            <option value="MEDICINE_PRICE">The medicine&apos;s price</option>
            <option value="BATCH_MRP">The batch&apos;s MRP</option>
          </Select>
        </Field>
        <Checkbox id="settings-mrp-gst" label="The MRP already includes GST" description="Tax is backed out of the MRP, and the customer pays the MRP." {...register("mrpIncludesGst")} />
        <Field label="Margin floor (%)" htmlFor="settings-margin" hint="A sale below this margin needs a reason. 0 switches the check off." error={errors.marginFloorPercent?.message}>
          <Input id="settings-margin" inputMode="numeric" className="w-28 font-mono" invalid={!!errors.marginFloorPercent} {...register("marginFloorPercent")} />
        </Field>
      </fieldset>
      <Field label="Refills allowed per prescription" htmlFor="settings-refills" hint="How many times a prescription can be filled again after the first fill. 0 switches refills off." error={errors.maxRefills?.message}>
        <Input id="settings-refills" inputMode="numeric" className="w-28 font-mono" invalid={!!errors.maxRefills} {...register("maxRefills")} />
      </Field>
      <Field label="Terms printed on invoices" htmlFor="settings-terms" error={errors.invoiceTerms?.message}>
        <Textarea id="settings-terms" rows={3} invalid={!!errors.invoiceTerms} {...register("invoiceTerms")} />
      </Field>
      <div className="flex gap-2">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? "Saving…" : "Save settings"}
        </Button>
        <Link href="/pharmacy/sales" className={buttonClass("secondary")}>
          Back to counter sales
        </Link>
      </div>
    </form>
  );
}
