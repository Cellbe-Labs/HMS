"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { useForm, useWatch } from "react-hook-form";
import { PatientHeader } from "@/features/patients";
import { Alert } from "@/shared/components/alert";
import { Button, buttonClass } from "@/shared/components/button";
import { DataTable, type Column } from "@/shared/components/data-table";
import { Field, Input, Select } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { PageSkeleton } from "@/shared/components/skeleton";
import { StatusPill } from "@/shared/components/status-pill";
import { usePermission } from "@/shared/hooks/use-permission";
import { formatDate, formatMoney, todayIn } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { saleErrorOf } from "../api/pharmacy-api";
import { useCreateReturn, useSale } from "../hooks/use-pharmacy";
import { refundPreviewMinor, returnFormSchema, returnFormToBody, type ReturnFormValues } from "../schemas/pharmacy-schemas";
import { PAYMENT_MODES, type PaymentMode, type PharmacySaleDetail, type PharmacySaleLineDetail } from "../types";

const noSubscribe = () => () => {};

// Medicines brought back against one sale. Each line can return at most what was sold on it; the
// refund is that share of the line's total. Expired stock is recorded but not put back on the
// shelf. The cashier pays the refund through billing.
export function SaleReturnPage({ saleId }: { saleId: string }) {
  const { hospital } = useSessionInfo();
  const sale = useSale(saleId);
  const canReadPatients = usePermission("patients.read");
  if (sale.isError) {
    return (
      <Alert tone="critical" title="Sale could not load">
        {sale.error.message}
      </Alert>
    );
  }
  if (!sale.data) return <PageSkeleton variant="patient" />;
  if (sale.data.status === "CANCELLED") {
    return (
      <div className="flex flex-col gap-4">
        <Alert tone="warning" title={`${sale.data.saleNumber} was cancelled`}>
          Nothing can be returned on a cancelled sale. Its medicines already went back into stock.
        </Alert>
        <div>
          <Link href={`/pharmacy/sales/${sale.data.id}`} className={buttonClass("secondary")}>
            Open the sale
          </Link>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      {sale.data.patientId && canReadPatients && <PatientHeader patientId={sale.data.patientId} />}
      <PageHeader
        title={`Return medicines on ${sale.data.saleNumber}`}
        description={`${sale.data.patientName ?? "Walk-in customer"} · ${formatDate(sale.data.createdAt, hospital.timezone)}`}
        actions={
          <Link href={`/pharmacy/sales/${sale.data.id}`} className={buttonClass("secondary")}>
            Open the sale
          </Link>
        }
      />
      <ReturnForm sale={sale.data} />
    </div>
  );
}

// What can still be returned on a line: what was sold less what came back before. The API checks
// again (RETURN_OVER_SOLD) in case another return was recorded meanwhile.
function returnableOf(line: PharmacySaleLineDetail) {
  return Math.max(0, line.quantity - line.returnedQuantity);
}

// Also the ward return form (`ward`): there the refund comes off the patient's running bill.
export function ReturnForm({ sale, doneHref, ward = false }: { sale: PharmacySaleDetail; doneHref?: string; ward?: boolean }) {
  const router = useRouter();
  const { hospital } = useSessionInfo();
  const createReturn = useCreateReturn();
  const today = useSyncExternalStore(noSubscribe, () => todayIn(hospital.timezone), () => "");
  const [formError, setFormError] = useState<{ title: string; message: string } | null>(null);
  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<ReturnFormValues>({
    resolver: zodResolver(returnFormSchema),
    defaultValues: {
      reason: "",
      refundMode: sale.payments[0]?.mode ?? "CASH",
      items: sale.lines.map((l) => ({ saleLineId: l.id, medicineId: l.medicineId, batchId: l.batchId, returnable: returnableOf(l), quantity: "" })),
    },
  });
  const items = useWatch({ control, name: "items" });
  const money = (minor: number) => formatMoney(minor, hospital.currency);

  const refundFor = (idx: number) => {
    const line = sale.lines[idx];
    const qty = Number(items[idx]?.quantity);
    if (!line || !Number.isInteger(qty) || qty <= 0 || qty > returnableOf(line)) return 0;
    return refundPreviewMinor(line.totalMinor, line.quantity, qty);
  };
  const refundTotal = sale.lines.reduce((sum, _l, idx) => sum + refundFor(idx), 0);
  const indexOf = (line: PharmacySaleLineDetail) => sale.lines.indexOf(line);

  const columns: Column<PharmacySaleLineDetail>[] = [
    { key: "medicine", header: "Medicine", cell: (l) => (returnableOf(l) > 0 ? <label htmlFor={`return-${indexOf(l)}`}>{l.medicineName}</label> : l.medicineName) },
    {
      key: "batch",
      header: "Batch",
      cell: (l) => (
        <span className="font-mono text-label">
          {l.batchNumber}
          <span className="block text-ink-muted">exp {formatDate(l.expiryDate, "UTC")}</span>
        </span>
      ),
    },
    {
      key: "state",
      header: "Goes back",
      cell: (l) =>
        today && l.expiryDate < today ? <StatusPill tone="warning">Expired: not restocked</StatusPill> : <StatusPill tone="success">To stock</StatusPill>,
    },
    { key: "sold", header: "Sold", numeric: true, cell: (l) => l.quantity },
    { key: "returned", header: "Returned", numeric: true, cell: (l) => l.returnedQuantity },
    { key: "total", header: "Line total", numeric: true, cell: (l) => <span className="font-mono">{money(l.totalMinor)}</span> },
    {
      key: "qty",
      header: "Return",
      cell: (l) => {
        const idx = indexOf(l);
        const e = errors.items?.[idx]?.quantity?.message;
        if (returnableOf(l) === 0) return <span className="text-label text-ink-muted">All returned</span>;
        return (
          <div className="flex flex-col gap-1">
            <Input
              id={`return-${idx}`}
              inputMode="numeric"
              className="w-20 font-mono"
              invalid={!!e}
              aria-describedby={`return-${idx}-hint`}
              {...register(`items.${idx}.quantity`)}
            />
            <span id={`return-${idx}-hint`} className={`text-caption ${e ? "text-critical" : "text-ink-muted"}`}>
              {e ?? `Up to ${returnableOf(l)}`}
            </span>
          </div>
        );
      },
    },
    {
      key: "refund",
      header: "Refund",
      numeric: true,
      cell: (l) => (
        <span className="font-mono" aria-label={`Refund for ${l.medicineName}`}>
          {money(refundFor(indexOf(l)))}
        </span>
      ),
    },
  ];

  const onSubmit = handleSubmit((values) => {
    setFormError(null);
    const body = returnFormToBody(values, sale.id);
    createReturn.mutate({ ...body, refundMode: ward || sale.billId ? null : body.refundMode }, {
      onSuccess: (res) => {
        toast(res.refundTo === "RUNNING_BILL" ? `${res.returnNumber}: ${money(res.totalMinor)} taken off the running bill` : `${res.returnNumber}: ${money(res.totalMinor)} to refund`);
        // A counter return goes on to its credit note; a ward return back to the indent.
        router.push(doneHref ?? `/pharmacy/returns/${res.id}?print=1`);
      },
      onError: (error) => setFormError(saleErrorOf(error)),
    });
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {formError && (
        <Alert tone="critical" title={formError.title}>
          {formError.message}
        </Alert>
      )}
      {sale.lines.every((l) => returnableOf(l) === 0) && (
        <Alert tone="info" title="Everything on this sale has been returned">
          There is nothing left to return.
        </Alert>
      )}
      <DataTable caption={`Lines on ${sale.saleNumber}`} columns={columns} rows={sale.lines} rowKey={(l) => l.id} />
      {errors.items?.message && <p className="text-label font-medium text-critical">{errors.items.message}</p>}

      <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
        <Field label="Reason for the return" htmlFor="return-reason" required error={errors.reason?.message}>
          <Input id="return-reason" invalid={!!errors.reason} {...register("reason")} />
        </Field>
        {!ward && !sale.billId && (
          <Field label="Refund paid by" htmlFor="return-refund-mode">
            <Select id="return-refund-mode" {...register("refundMode")}>
              {PAYMENT_MODES.map((m: { value: PaymentMode; label: string }) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
        <p>
          Refund <span className="font-mono font-semibold">{money(refundTotal)}</span>
          <span className="block text-label text-ink-muted">
            {ward ? "Taken off the patient's running bill while the stay is open." : "Paid out by the cashier through billing."}
          </span>
        </p>
        <Button type="submit" disabled={createReturn.isPending || sale.lines.every((l) => returnableOf(l) === 0)}>
          {createReturn.isPending ? "Recording return…" : "Record return"}
        </Button>
      </div>
    </form>
  );
}
