"use client";

import { useHospital } from "@/features/settings";
import { Alert } from "@/shared/components/alert";
import { PrintLayout } from "@/shared/components/print-layout";
import { PageSkeleton } from "@/shared/components/skeleton";
import { ApiError } from "@/shared/lib/api-client";
import { formatDateTime, formatMoney } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { amountInWords } from "../gst";
import { useBill, usePayment } from "../hooks/use-billing";
import { BILL_ITEM_CATEGORY_LABELS, PAYMENT_MODE_LABELS, type PaymentKind } from "../types";

const TITLES: Record<PaymentKind, string> = { PAYMENT: "Payment receipt", DEPOSIT: "Advance deposit receipt", REFUND: "Refund voucher" };

// The HSN/SAC codes of the bill a receipt settles, for the GST record. Empty while loading.
function BillHsnSac({ billId }: { billId: string }) {
  const bill = useBill(billId);
  const codes = [...new Set((bill.data?.items ?? []).map((i) => i.hsnSac).filter((c): c is string => Boolean(c)))];
  return <>{codes.length > 0 ? codes.join(", ") : "—"}</>;
}

// What the money was for: the lines of the bill it settles, then where that bill stands.
function PaidFor({ billId, paidMinor, dueAfterMinor, money }: { billId: string; paidMinor: number; dueAfterMinor: number | null | undefined; money: (minor: number) => string }) {
  const bill = useBill(billId);
  if (!bill.data) return null;
  const cell = "border border-border-strong px-1.5 py-1";
  const total = (label: string, value: string) => (
    <tr className="font-bold">
      <td className={cell} colSpan={2}>
        {label}
      </td>
      <td className={`${cell} text-right font-mono`}>{value}</td>
    </tr>
  );
  return (
    <table className="w-full border-collapse text-[9.5pt]" aria-label="What this payment is for">
      <caption className="pb-1 text-left font-bold uppercase">What this payment is for</caption>
      <thead>
        <tr>
          <th className={`${cell} text-left`}>Service or medicine</th>
          <th className={`${cell} text-right`}>Qty</th>
          <th className={`${cell} text-right`}>Amount</th>
        </tr>
      </thead>
      <tbody>
        {bill.data.items.map((i) => (
          <tr key={i.id}>
            <td className={cell}>
              {i.name}
              <span className="block text-[8pt]">{BILL_ITEM_CATEGORY_LABELS[i.category] ?? "Other"}</span>
            </td>
            <td className={`${cell} text-right font-mono`}>{i.quantity}</td>
            <td className={`${cell} text-right font-mono`}>{money(i.totalMinor)}</td>
          </tr>
        ))}
        {total("Bill total (with tax, after discount)", money(bill.data.totalMinor))}
        {total("Paid with this receipt", money(paidMinor))}
        {dueAfterMinor != null && total(dueAfterMinor > 0 ? "Still to pay after this" : "Nothing more to pay on this bill", money(dueAfterMinor))}
      </tbody>
    </table>
  );
}

// One printed receipt: who paid, how much (in figures and words), how, and against which bill.
export function ReceiptPrintPage({ paymentId }: { paymentId: string }) {
  const { hospital: session } = useSessionInfo();
  const payment = usePayment(paymentId);
  const hospital = useHospital();

  if (payment.isPending || hospital.isPending) return <PageSkeleton />;
  if (payment.isError) {
    const missing = payment.error instanceof ApiError && payment.error.status === 404;
    return (
      <Alert tone={missing ? "warning" : "critical"} title={missing ? "Receipt not found" : "Receipt could not load"}>
        {missing ? "Go back to Receipts and search again." : payment.error.message}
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

  const p = payment.data;
  const refund = p.kind === "REFUND";
  const row = (label: string, value: React.ReactNode, mono = false) => (
    <>
      <dt className="font-bold">{label}</dt>
      <dd className={mono ? "font-mono" : ""}>{value}</dd>
    </>
  );

  return (
    <PrintLayout
      hospital={hospital.data}
      title={TITLES[p.kind]}
      backHref={p.bill ? `/billing/${p.bill.id}` : "/billing/payments"}
      backLabel={p.bill ? "Back to bill" : "Back to receipts"}
    >
      <div className="flex flex-col gap-4 text-[10pt] leading-normal">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          {row(refund ? "Voucher no." : "Receipt no.", p.receiptNumber, true)}
          {row("Date", formatDateTime(p.receivedAt, session.timezone), true)}
          {row(refund ? "Paid to" : "Received from", p.patient.fullName)}
          {row("MRN", p.patient.mrn, true)}
          {row("Against", p.bill ? <span className="font-mono">{p.bill.billNumber}</span> : refund ? "Deposit balance" : "Advance deposit")}
          {p.bill && row("HSN/SAC", <BillHsnSac billId={p.bill.id} />, true)}
          {row("How paid", `${PAYMENT_MODE_LABELS[p.mode]}${p.reference ? ` · ${p.reference}` : ""}`)}
          {p.note && row("Note", p.note)}
          {p.billDueAfterMinor != null && row("Balance due", formatMoney(p.billDueAfterMinor, session.currency), true)}
        </dl>

        <div className="flex items-baseline justify-between border-y-2 border-ink py-2">
          <span className="font-bold uppercase">{refund ? "Amount refunded" : "Amount received"}</span>
          <span className="font-mono text-[14pt] font-bold" aria-label="Amount">
            {formatMoney(p.amountMinor, session.currency)}
          </span>
        </div>
        <p>
          <span className="font-bold">In words: </span>
          {amountInWords(p.amountMinor)}
        </p>

        {p.bill && !refund && <PaidFor billId={p.bill.id} paidMinor={p.amountMinor} dueAfterMinor={p.billDueAfterMinor} money={(m) => formatMoney(m, session.currency)} />}
        {p.kind === "DEPOSIT" && <p>This is an advance held for you. It is used against your hospital bill, and anything not used is returned to you.</p>}
        {refund && <p>This money has been returned to you.</p>}

        <div className="mt-8 flex items-end justify-between text-[9pt]">
          <span>{p.receivedBy?.name ? `${refund ? "Paid" : "Received"} by ${p.receivedBy.name}` : ""}</span>
          <span className="border-t border-ink px-6 pt-1">Authorised signatory</span>
        </div>
      </div>
    </PrintLayout>
  );
}
