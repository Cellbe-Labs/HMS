"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { useHospital } from "@/features/settings";
import { Alert } from "@/shared/components/alert";
import { Button, buttonClass } from "@/shared/components/button";
import { Dialog } from "@/shared/components/dialog";
import { Field, Input, Select } from "@/shared/components/field";
import { PrintLayout, type PrintPaper } from "@/shared/components/print-layout";
import { QrCode } from "@/shared/components/qr-code";
import { amountInWords } from "@/shared/lib/amount-in-words";
import { PageSkeleton } from "@/shared/components/skeleton";
import { usePermission } from "@/shared/hooks/use-permission";
import { ApiError } from "@/shared/lib/api-client";
import { formatDate, formatDateTime, formatMoney, minorToInput } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { saleErrorOf } from "../api/pharmacy-api";
import { useCancelSale, useSale, useSettleCredit } from "../hooks/use-pharmacy";
import { cancelIndentSchema, hsnSummary, settleCreditSchema, settleCreditToBody, type CancelIndentValues, type SettleCreditInput, type SettleCreditValues } from "../schemas/pharmacy-schemas";
import { PAYMENT_MODES, type PharmacySaleDetail } from "../types";
import { DispenseSlip, MedicineLabels, saleQrValue, ThermalReceipt } from "./sale-prints";

type PrintView = "invoice" | "receipt" | "slip" | "labels";
const VIEWS: { value: PrintView; label: string; paper: PrintPaper }[] = [
  { value: "invoice", label: "Invoice (A4)", paper: "a4" },
  { value: "receipt", label: "Receipt (80 mm)", paper: "thermal" },
  { value: "slip", label: "Dispense slip", paper: "a4" },
  { value: "labels", label: "Medicine labels", paper: "label" },
];

const cell = "border border-black/40 px-1.5 py-1";
const num = `${cell} text-right font-mono whitespace-nowrap`;

// The pharmacy invoice: each line keeps the batch, price and GST it was sold with. A sale for a
// registered patient is also on their bill, whose number is shown.
export function SaleDetailPage({ saleId }: { saleId: string }) {
  const { hospital: session } = useSessionInfo();
  const sale = useSale(saleId);
  const hospital = useHospital();
  const canReturn = usePermission("pharmacy.returns.create");
  const canCancel = usePermission("pharmacy.sales.cancel");
  const canReceive = usePermission("pharmacy.dispense");
  const [cancelling, setCancelling] = useState(false);
  const [receiving, setReceiving] = useState(false);
  const [view, setView] = useState<PrintView>("invoice");
  // Straight after a sale is recorded the cashier lands here with ?print=1: offer the print at once.
  const [prompt, setPrompt] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPrompt(new URLSearchParams(window.location.search).get("print") === "1");
  }, []);

  if (sale.isPending || hospital.isPending) return <PageSkeleton />;
  if (sale.isError) {
    const missing = sale.error instanceof ApiError && sale.error.status === 404;
    return (
      <Alert tone={missing ? "warning" : "critical"} title={missing ? "Sale not found" : "Sale could not load"}>
        {missing ? "Go back to Sales and search again." : sale.error.message}
      </Alert>
    );
  }
  if (hospital.isError) {
    return (
      <Alert tone="critical" title="Hospital details could not load">
        {hospital.error.message}
      </Alert>
    );
  }

  const s = sale.data;
  const money = (minor: number) => formatMoney(minor, session.currency);
  const tz = session.timezone;
  const current = VIEWS.find((v) => v.value === view)!;
  const hasDosage = s.lines.some((l) => l.dosage || l.instructions);
  const anyMrp = s.lines.some((l) => l.mrpMinor > 0);
  const anyDiscount = s.discountMinor > 0;

  return (
    <PrintLayout
      hospital={hospital.data}
      title={view === "invoice" ? (s.taxMinor > 0 ? "Tax invoice" : "Bill of supply") : current.label}
      subtitle={`Pharmacy sale ${s.saleNumber}`}
      backHref="/pharmacy/sales"
      backLabel="Back to sales"
      showDrugLicence
      paper={current.paper}
      actions={
        <>
          <div role="group" aria-label="What to print" className="flex flex-wrap gap-1">
            {VIEWS.filter((v) => v.value !== "slip" || s.prescriptionId || hasDosage).map((v) => (
              <Button key={v.value} size="sm" variant={view === v.value ? "primary" : "secondary"} aria-pressed={view === v.value} onClick={() => setView(v.value)}>
                {v.label}
              </Button>
            ))}
          </div>
          {s.status === "COMPLETED" && (
          <>
            {sale.data.credit && sale.data.credit.outstandingMinor > 0 && canReceive && (
              <Button size="sm" onClick={() => setReceiving(true)}>
                Receive payment
              </Button>
            )}
            {canReturn && (
              <Link href={`/pharmacy/sales/${s.id}/return`} className={buttonClass("secondary", "sm")}>
                Return medicines
              </Link>
            )}
            {canCancel && (
              <Button variant="danger" size="sm" onClick={() => setCancelling(true)}>
                Cancel sale
              </Button>
            )}
          </>
          )}
        </>
      }
    >
      <CancelSaleDialog sale={s} open={cancelling} onClose={() => setCancelling(false)} />
      {s.credit && <ReceivePaymentDialog sale={s} open={receiving} onClose={() => setReceiving(false)} />}
      {s.credit && s.credit.outstandingMinor > 0 && (
        <p className="mb-3 rounded-md border border-warning p-3 text-label font-medium print:hidden" role="status">
          On account to {s.credit.clientName}: {money(s.credit.outstandingMinor)} still to receive{s.credit.dueDate ? `, due ${formatDate(s.credit.dueDate, "UTC")}` : ""}.
        </p>
      )}
      {prompt && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary bg-primary-soft p-3 print:hidden">
          <p className="text-label font-medium">Sale recorded. Print the {s.patientId ? "invoice" : "receipt"} now?</p>
          <div className="flex gap-2">
            <Button
              size="sm"
              onClick={() => {
                setPrompt(false);
                if (!s.patientId) setView("receipt");
                setTimeout(() => window.print(), 150);
              }}
            >
              Print
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setPrompt(false)}>
              Not now
            </Button>
          </div>
        </div>
      )}
      {view === "receipt" && <ThermalReceipt sale={s} currency={session.currency} timeZone={tz} />}
      {view === "slip" && <DispenseSlip sale={s} timeZone={tz} />}
      {view === "labels" && <MedicineLabels sale={s} />}
      {view === "invoice" && (
      <div className="flex flex-col gap-4 text-[10pt] leading-normal">
        {s.status === "CANCELLED" && (
          <p className="border border-black px-2 py-1 text-center text-[11pt] font-semibold uppercase">
            Cancelled{s.cancelReason ? `: ${s.cancelReason}` : ""}
          </p>
        )}
        <div className="grid grid-cols-2 gap-4 text-[9.5pt]">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3">
            <dt className="font-semibold">Patient</dt>
            <dd>{s.patientName ?? "Walk-in customer"}</dd>
            {s.uhid && (
              <>
                <dt className="font-semibold">MRN</dt>
                <dd className="font-mono">{s.uhid}</dd>
              </>
            )}
            {s.patientPhone && (
              <>
                <dt className="font-semibold">Phone</dt>
                <dd className="font-mono">{s.patientPhone}</dd>
              </>
            )}
            {s.patientAddress && (
              <>
                <dt className="font-semibold">Address</dt>
                <dd>{s.patientAddress}</dd>
              </>
            )}
            {s.prescriberName && (
              <>
                <dt className="font-semibold">Doctor</dt>
                <dd>
                  {s.prescriberName}
                  {s.prescriberRegistrationNumber && <span className="font-mono"> ({s.prescriberRegistrationNumber})</span>}
                </dd>
              </>
            )}
          </dl>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3">
            <dt className="font-semibold">Invoice no.</dt>
            <dd className="font-mono">{s.saleNumber}</dd>
            <dt className="font-semibold">Date</dt>
            <dd className="font-mono">{formatDateTime(s.createdAt, tz)}</dd>
            {s.billNumber && (
              <>
                <dt className="font-semibold">On bill</dt>
                <dd className="font-mono">{s.billNumber}</dd>
              </>
            )}
            {s.priceListName && (
              <>
                <dt className="font-semibold">Price list</dt>
                <dd>{s.priceListName}</dd>
              </>
            )}
            {s.cashierName && (
              <>
                <dt className="font-semibold">Cashier</dt>
                <dd>{s.cashierName}</dd>
              </>
            )}
          </dl>
        </div>

        <table className="w-full border-collapse text-[9pt]" aria-label="Medicines sold">
          <thead>
            <tr className="text-left">
              <th className={cell}>#</th>
              <th className={cell}>Medicine</th>
              <th className={cell}>HSN</th>
              <th className={cell}>Batch</th>
              <th className={cell}>Expiry</th>
              <th className={`${cell} text-right`}>Qty</th>
              {anyMrp && <th className={`${cell} text-right`}>MRP</th>}
              <th className={`${cell} text-right`}>Rate</th>
              {anyDiscount && <th className={`${cell} text-right`}>Disc.</th>}
              <th className={`${cell} text-right`}>GST</th>
              <th className={`${cell} text-right`}>CGST</th>
              <th className={`${cell} text-right`}>SGST</th>
              <th className={`${cell} text-right`}>Amount</th>
            </tr>
          </thead>
          <tbody>
            {s.lines.map((l, index) => (
              <tr key={l.id}>
                <td className={`${cell} font-mono`}>{index + 1}</td>
                <td className={cell}>
                  {l.medicineName}
                  {l.isScheme && <span className="block text-[8pt]">Free: {l.schemeLabel ?? "scheme"}</span>}
                  {!l.isScheme && l.markdownPercent ? <span className="block text-[8pt]">Near-expiry markdown {l.markdownPercent}%</span> : null}
                  {l.substitutionReason && <span className="block text-[8pt]">Given in place of the prescribed medicine: {l.substitutionReason}</span>}
                </td>
                <td className={`${cell} font-mono`}>{l.hsnCode ?? "—"}</td>
                <td className={`${cell} font-mono`}>{l.batchNumber}</td>
                <td className={`${cell} font-mono`}>{formatDate(l.expiryDate, "UTC")}</td>
                <td className={num}>{l.quantity}</td>
                {anyMrp && <td className={num}>{l.mrpMinor > 0 ? money(l.mrpMinor) : "—"}</td>}
                <td className={num}>{money(l.unitPriceMinor)}</td>
                {anyDiscount && <td className={num}>{l.discountMinor > 0 ? money(l.discountMinor) : "—"}</td>}
                <td className={num}>{l.taxPercent > 0 ? `${l.taxPercent}%` : "Nil"}</td>
                <td className={num}>{money(l.cgstMinor)}</td>
                <td className={num}>{money(l.sgstMinor)}</td>
                <td className={num}>{money(l.totalMinor)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {s.taxMinor > 0 && (
          <table className="w-full border-collapse text-[9pt]" aria-label="HSN-wise GST summary">
            <caption className="pb-1 text-left text-[9pt] font-semibold uppercase">HSN-wise GST summary</caption>
            <thead>
              <tr>
                <th className={`${cell} text-left`}>HSN</th>
                <th className={`${cell} text-right`}>GST rate</th>
                <th className={`${cell} text-right`}>Taxable value</th>
                <th className={`${cell} text-right`}>CGST</th>
                <th className={`${cell} text-right`}>SGST</th>
                <th className={`${cell} text-right`}>Total tax</th>
              </tr>
            </thead>
            <tbody>
              {hsnSummary(s.lines).map((r) => (
                <tr key={`${r.hsnCode ?? ""}|${r.taxPercent}`}>
                  <td className={`${cell} font-mono`}>{r.hsnCode ?? "Not set"}</td>
                  <td className={num}>{r.taxPercent > 0 ? `${r.taxPercent}%` : "Nil"}</td>
                  <td className={num}>{money(r.taxableMinor)}</td>
                  <td className={num}>{money(r.cgstMinor)}</td>
                  <td className={num}>{money(r.sgstMinor)}</td>
                  <td className={num}>{money(r.taxMinor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <dl className="ml-auto flex min-w-64 flex-col gap-0.5 text-[9.5pt]" aria-label="Sale totals">
          <div className="flex justify-between gap-6">
            <dt>Subtotal</dt>
            <dd className="font-mono">{money(s.subtotalMinor)}</dd>
          </div>
          {anyDiscount && (
            <div className="flex justify-between gap-6">
              <dt>Discount{s.discountReason ? ` (${s.discountReason})` : ""}</dt>
              <dd className="font-mono">-{money(s.discountMinor)}</dd>
            </div>
          )}
          <div className="flex justify-between gap-6">
            <dt>CGST</dt>
            <dd className="font-mono">{money(s.cgstMinor)}</dd>
          </div>
          <div className="flex justify-between gap-6">
            <dt>SGST</dt>
            <dd className="font-mono">{money(s.sgstMinor)}</dd>
          </div>
          {s.roundOffMinor !== 0 && (
            <div className="flex justify-between gap-6">
              <dt>Round off</dt>
              <dd className="font-mono">{money(s.roundOffMinor)}</dd>
            </div>
          )}
          <div className="flex justify-between gap-6 border-t border-black pt-1 text-[11pt] font-semibold">
            <dt>Total</dt>
            <dd className="font-mono">{money(s.payableMinor)}</dd>
          </div>
          {s.payments.map((pay, i) => (
            <div key={i} className="flex justify-between gap-6">
              <dt>
                Paid by {PAYMENT_MODES.find((m) => m.value === pay.mode)?.label ?? pay.mode}
                {pay.reference ? ` (${pay.reference})` : ""}
              </dt>
              <dd className="font-mono">{money(pay.amountMinor)}</dd>
            </div>
          ))}
          {s.tenderedMinor != null && (
            <>
              <div className="flex justify-between gap-6">
                <dt>Cash handed over</dt>
                <dd className="font-mono">{money(s.tenderedMinor)}</dd>
              </div>
              <div className="flex justify-between gap-6">
                <dt>Change given</dt>
                <dd className="font-mono">{money(s.changeMinor)}</dd>
              </div>
            </>
          )}
          {s.credit && (
            <>
              <div className="flex justify-between gap-6 font-semibold">
                <dt>On credit: {s.credit.clientName}</dt>
                <dd className="font-mono">{money(s.credit.outstandingMinor)}</dd>
              </div>
              {(s.credit.dueDate || s.credit.reference) && (
                <div className="flex justify-between gap-6">
                  <dt>{s.credit.reference ? `Their reference ${s.credit.reference}` : ""}</dt>
                  <dd className="font-mono">{s.credit.dueDate ? `Due ${formatDate(s.credit.dueDate, "UTC")}` : ""}</dd>
                </div>
              )}
            </>
          )}
          {s.billId && !s.payer && (
            <div className="flex justify-between gap-6">
              <dt>Due</dt>
              <dd className="font-mono">{money(s.payableMinor)} on bill {s.billNumber}</dd>
            </div>
          )}
          {s.payer && (
            <>
              <div className="flex justify-between gap-6">
                <dt>Covered by {s.payer.name ?? s.payer.tariffName ?? "payer"}</dt>
                <dd className="font-mono">{money(s.payer.coveredMinor)}</dd>
              </div>
              <div className="flex justify-between gap-6 font-semibold">
                <dt>Patient pays</dt>
                <dd className="font-mono">{money(s.payer.patientShareMinor)}</dd>
              </div>
              {s.payer.preauthNumber && (
                <div className="flex justify-between gap-6">
                  <dt>Pre-authorisation</dt>
                  <dd className="font-mono">{s.payer.preauthNumber}</dd>
                </div>
              )}
            </>
          )}
        </dl>

        <p className="text-[9pt] font-medium">Amount in words: {amountInWords(s.payableMinor)}</p>
        {s.note && <p className="text-[9pt]">Note: {s.note}</p>}

        <div className="flex items-end justify-between gap-4 text-[8.5pt]">
          <span>{s.terms ?? "Unexpired medicines can be returned with this invoice."}</span>
          <QrCode value={saleQrValue(s)} size="20mm" label={`Invoice ${s.saleNumber}, ${money(s.payableMinor)}`} />
        </div>

        <div className="mt-4 flex items-end justify-between text-[9pt]">
          <span />
          <span className="border-t border-black px-6 pt-1 text-center">
            Pharmacist
            {s.pharmacistName && (
              <span className="block">
                {s.pharmacistName}
                {s.pharmacistRegistrationNumber && <span className="block font-mono">Reg. no. {s.pharmacistRegistrationNumber}</span>}
              </span>
            )}
          </span>
        </div>
      </div>
      )}
    </PrintLayout>
  );
}

// Money received later on a sale on account, up to what is outstanding.
function ReceivePaymentDialog({ sale, open, onClose }: { sale: PharmacySaleDetail; open: boolean; onClose: () => void }) {
  const { hospital } = useSessionInfo();
  const currency = hospital.currency;
  const settle = useSettleCredit(sale.id);
  const outstanding = sale.credit?.outstandingMinor ?? 0;
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<SettleCreditInput, unknown, SettleCreditValues>({ resolver: zodResolver(settleCreditSchema(outstanding)), defaultValues: { amount: minorToInput(outstanding), mode: "CASH", reference: "" } });
  // The amount offered is what is still outstanding, also after a part payment.
  useEffect(() => {
    if (open) reset({ amount: minorToInput(outstanding), mode: "CASH", reference: "" });
  }, [open, outstanding, reset]);
  const close = () => {
    settle.reset();
    onClose();
  };
  const onSubmit = handleSubmit((values) =>
    settle.mutate(settleCreditToBody(values, sale.version), {
      onSuccess: () => {
        toast("Payment recorded");
        close();
      },
    }),
  );
  return (
    <Dialog
      open={open}
      onClose={close}
      title={`Receive payment from ${sale.credit?.clientName ?? "the client"}`}
      description={`Outstanding ${formatMoney(outstanding, currency)}. Part payments are fine.`}
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" form="receive-credit" disabled={settle.isPending}>
            {settle.isPending ? "Saving…" : "Record payment"}
          </Button>
        </>
      }
    >
      <form id="receive-credit" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {settle.isError && (
          <Alert tone="critical" title="Payment not recorded">
            {settle.error.message}
          </Alert>
        )}
        <Field label="Amount" htmlFor="credit-amount" required error={errors.amount?.message}>
          <Input id="credit-amount" inputMode="decimal" className="font-mono" invalid={!!errors.amount} {...register("amount")} />
        </Field>
        <Field label="Paid by" htmlFor="credit-mode">
          <Select id="credit-mode" {...register("mode")}>
            {PAYMENT_MODES.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Reference" htmlFor="credit-ref" error={errors.reference?.message} hint="UPI, card slip or cheque number">
          <Input id="credit-ref" className="font-mono" {...register("reference")} />
        </Field>
      </form>
    </Dialog>
  );
}

function CancelSaleDialog({ sale, open, onClose }: { sale: PharmacySaleDetail; open: boolean; onClose: () => void }) {
  const cancel = useCancelSale(sale.id);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CancelIndentValues>({ resolver: zodResolver(cancelIndentSchema), defaultValues: { reason: "" } });
  const close = () => {
    reset();
    cancel.reset();
    onClose();
  };
  const onSubmit = handleSubmit((values) =>
    cancel.mutate(
      { version: sale.version, reason: values.reason },
      {
        onSuccess: () => {
          toast(`${sale.saleNumber} cancelled`);
          close();
        },
      },
    ),
  );
  return (
    <Dialog
      open={open}
      onClose={close}
      title={`Cancel ${sale.saleNumber}?`}
      description="The medicines go back into stock and the unpaid bill is cancelled. A sale with returns or a final bill cannot be cancelled."
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Keep sale
          </Button>
          <Button variant="danger" type="submit" form="cancel-sale" disabled={cancel.isPending}>
            {cancel.isPending ? "Cancelling…" : "Cancel sale"}
          </Button>
        </>
      }
    >
      <form id="cancel-sale" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {cancel.isError && (
          <Alert tone="critical" title={saleErrorOf(cancel.error).title}>
            {cancel.error.message}
          </Alert>
        )}
        <Field label="Reason" htmlFor="cancel-sale-reason" required error={errors.reason?.message}>
          <Input id="cancel-sale-reason" invalid={!!errors.reason} {...register("reason")} />
        </Field>
      </form>
    </Dialog>
  );
}
