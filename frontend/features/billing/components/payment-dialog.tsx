"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Alert } from "@/shared/components/alert";
import { Button, buttonClass } from "@/shared/components/button";
import { Dialog } from "@/shared/components/dialog";
import { Field, Input, Select } from "@/shared/components/field";
import { formatMoney, minorToInput } from "@/shared/lib/format";
import { ApiError } from "@/shared/lib/api-client";
import { applyApiErrors } from "@/shared/lib/forms";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { useRecordPayment, useRequestRefund } from "../hooks/use-billing";
import { paymentFormToBody, paymentSchema, type PaymentFormInput, type PaymentFormValues } from "../schemas/billing-schemas";
import { MONEY_MODES, PAYMENT_MODE_LABELS, type Payment, type PaymentKind, type PaymentMode } from "../types";

export interface PaymentTarget {
  kind: PaymentKind;
  patientId: string;
  // With a bill: a payment on it, or a refund of what was paid on it. Without: a deposit, or a
  // refund from the deposit.
  bill: { id: string; billNumber: string | null; dueMinor: number; paidMinor: number } | null;
  depositBalanceMinor: number;
}

function titleOf(target: PaymentTarget) {
  if (target.kind === "PAYMENT") return `Take payment on ${target.bill?.billNumber}`;
  if (target.kind === "DEPOSIT") return "Take an advance deposit";
  return target.bill ? `Refund on ${target.bill.billNumber}` : "Refund from the deposit";
}

// Which modes make sense: paying from the deposit only when it holds money; a bill refund can go
// back into the deposit; deposits and deposit refunds are real money only.
function modesFor(target: PaymentTarget): PaymentMode[] {
  if (target.kind === "PAYMENT") return target.depositBalanceMinor > 0 ? [...MONEY_MODES, "ADVANCE"] : [...MONEY_MODES];
  if (target.kind === "REFUND" && target.bill) return [...MONEY_MODES, "ADVANCE"];
  return [...MONEY_MODES];
}

function limitOf(target: PaymentTarget) {
  if (target.kind === "PAYMENT") return target.bill?.dueMinor ?? 0;
  if (target.kind === "REFUND") return target.bill ? target.bill.paidMinor : target.depositBalanceMinor;
  return null;
}

function PaymentForm({ target, onSaved, onRequested, onPaid }: { target: PaymentTarget; onSaved: (payment: Payment) => void; onRequested: () => void; onPaid?: () => void }) {
  const { hospital } = useSessionInfo();
  const record = useRecordPayment();
  const requestRefund = useRequestRefund();
  const [formError, setFormError] = useState<string | null>(null);
  const limit = limitOf(target);
  const modes = modesFor(target);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<PaymentFormInput, unknown, PaymentFormValues>({
    resolver: zodResolver(paymentSchema),
    defaultValues: { kind: target.kind, mode: "CASH", amount: limit ? minorToInput(limit) : "", reference: "", note: "" },
  });

  const onSubmit = handleSubmit((values) => {
    setFormError(null);
    if (limit !== null && values.amount > limit) {
      setError("amount", { message: `At most ${formatMoney(limit, hospital.currency)}` });
      return;
    }
    // A refund is asked for here and approved by someone else: no money moves yet.
    if (target.kind === "REFUND") {
      if ((values.note ?? "").trim().length < 3) {
        setError("note", { message: "Give the reason" });
        return;
      }
      requestRefund.mutate(
        { patientId: target.patientId, billId: target.bill?.id ?? null, mode: values.mode, amountMinor: values.amount, reason: (values.note ?? "").trim(), reference: values.reference ?? null },
        {
          onSuccess: () => {
            onRequested();
            toast("Refund requested: waiting for an approver");
          },
          onError: (error) => {
            const amountError = error instanceof ApiError ? error.fieldErrors().amountMinor : undefined;
            if (amountError) setError("amount", { message: amountError });
            setFormError(applyApiErrors(error, setError, ["mode", "amountMinor", "reference"]));
          },
        },
      );
      return;
    }
    record.mutate(paymentFormToBody(values, { patientId: target.patientId, billId: target.bill?.id ?? null }), {
      onSuccess: (payment) => {
        onPaid?.();
        onSaved(payment);
        toast(`${payment.receiptNumber}: ${formatMoney(payment.amountMinor, hospital.currency)} ${target.kind === "REFUND" ? "refunded" : "received"}`);
      },
      onError: (error) => {
        // The API names the amount amountMinor; the form field is amount.
        const amountError = error instanceof ApiError ? error.fieldErrors().amountMinor : undefined;
        if (amountError) setError("amount", { message: amountError });
        setFormError(applyApiErrors(error, setError, ["mode", "amountMinor", "reference", "note"]));
      },
    });
  });

  return (
    <form id="payment-form" onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
      {formError && (
        <div className="sm:col-span-2">
          <Alert tone="critical" title={target.kind === "REFUND" ? "Not requested" : "Not received"}>
            {formError}
          </Alert>
        </div>
      )}
      <Field
        label={`Amount (${hospital.currency})`}
        htmlFor="pay-amount"
        required
        hint={limit !== null ? `${target.kind === "PAYMENT" ? "Due" : "Up to"} ${formatMoney(limit, hospital.currency)}` : undefined}
        error={errors.amount?.message}
      >
        <Input id="pay-amount" inputMode="decimal" className="max-w-40 font-mono" invalid={!!errors.amount} {...register("amount")} />
      </Field>
      <Field label={target.kind === "REFUND" ? "Paid back by" : "Paid by"} htmlFor="pay-mode" required error={errors.mode?.message}>
        <Select id="pay-mode" invalid={!!errors.mode} {...register("mode")}>
          {modes.map((m) => (
            <option key={m} value={m}>
              {m === "ADVANCE"
                ? target.kind === "REFUND"
                  ? "Into the deposit"
                  : `From deposit (${formatMoney(target.depositBalanceMinor, hospital.currency)})`
                : PAYMENT_MODE_LABELS[m]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Reference (optional)" htmlFor="pay-ref" hint="Card slip, UPI or bank reference" error={errors.reference?.message}>
        <Input id="pay-ref" className="font-mono" invalid={!!errors.reference} {...register("reference")} />
      </Field>
      <Field label={target.kind === "REFUND" ? "Reason" : "Note (optional)"} htmlFor="pay-note" required={target.kind === "REFUND"} error={errors.note?.message}>
        <Input id="pay-note" invalid={!!errors.note} {...register("note")} />
      </Field>
    </form>
  );
}

// Payments, deposits and refunds share one dialog; each saves as a numbered receipt.
// `onPaid` lets a screen outside billing refresh what it shows once the receipt is saved.
// After saving, the dialog shows the receipt with a way to print it for the patient.
export function PaymentDialog({ target, onClose, onPaid }: { target: PaymentTarget | null; onClose: () => void; onPaid?: () => void }) {
  const { hospital } = useSessionInfo();
  const [saved, setSaved] = useState<Payment | null>(null);
  const [requested, setRequested] = useState(false);
  const close = () => {
    setSaved(null);
    setRequested(false);
    onClose();
  };
  const refund = target?.kind === "REFUND";
  return (
    <Dialog
      open={target !== null}
      onClose={close}
      title={requested ? "Refund requested" : saved ? "Receipt saved" : target ? titleOf(target) : ""}
      description={saved || requested ? undefined : refund ? "Someone else must approve this refund before the money is given back. It then gets its own receipt." : "A receipt number is given when you save."}
      footer={
        requested ? (
          <Button variant="secondary" onClick={close}>
            Done
          </Button>
        ) : saved ? (
          <>
            <Button variant="secondary" onClick={close}>
              Done
            </Button>
            <Link href={`/billing/payments/${saved.id}/print`} target="_blank" className={buttonClass("primary", "md")}>
              Print receipt
            </Link>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" form="payment-form" variant={refund ? "danger" : "primary"}>
              {refund ? "Ask for refund" : target?.kind === "DEPOSIT" ? "Take deposit" : "Take payment"}
            </Button>
          </>
        )
      }
    >
      {requested ? (
        <p className="text-body">The refund is waiting for an approver. It shows on the Approvals page, and the money moves only once it is approved and paid.</p>
      ) : saved ? (
        <dl className="grid gap-2 text-body">
          <div className="flex justify-between gap-4">
            <dt className="text-ink-muted">Receipt</dt>
            <dd className="font-mono">{saved.receiptNumber}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-ink-muted">{refund ? "Refunded" : target?.kind === "DEPOSIT" ? "Deposit received" : "Received"}</dt>
            <dd className="font-mono">{formatMoney(saved.amountMinor, hospital.currency)}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-ink-muted">Paid by</dt>
            <dd>{PAYMENT_MODE_LABELS[saved.mode]}</dd>
          </div>
        </dl>
      ) : (
        target && <PaymentForm target={target} onSaved={setSaved} onRequested={() => setRequested(true)} onPaid={onPaid} />
      )}
    </Dialog>
  );
}
