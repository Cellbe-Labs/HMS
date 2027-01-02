"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { BadgeCheck, Ban, FileMinus, Printer, Undo2, Wallet } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { PatientHeader } from "@/features/patients";
import { Alert } from "@/shared/components/alert";
import { Button, buttonClass } from "@/shared/components/button";
import { Card } from "@/shared/components/card";
import { DataTable, type Column } from "@/shared/components/data-table";
import { Dialog } from "@/shared/components/dialog";
import { Field, Input } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { PageSkeleton } from "@/shared/components/skeleton";
import { StatusPill } from "@/shared/components/status-pill";
import { useMinimumLoading } from "@/shared/hooks/use-minimum-loading";
import { usePermission } from "@/shared/hooks/use-permission";
import { ApiError } from "@/shared/lib/api-client";
import { formatDateTime, formatMoney, formatRate } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { useBill, useCancelBill, useFinaliseBill, useIssueCreditNote, usePatientAccount, useUpdateBill, useWriteOffBalance } from "../hooks/use-billing";
import { cancelSchema, creditNoteSchema, writeOffSchema, type CreditNoteFormInput, type CreditNoteFormValues, type WriteOffFormValues } from "../schemas/billing-schemas";
import { billSourceLabel, BILL_STATUS, PAYER_KIND_LABELS, type BillDetail, type BillItem, billNoteText } from "../types";
import { BillEditor, linesOf } from "./bill-editor";
import { BillTotals } from "./bill-totals";
import { BillHeadSummary, groupByHead } from "./bill-head-summary";
import { BillPackageControl } from "./packages-page";
import { PaymentLinksCard } from "./payment-links-card";
import { PaymentDialog, type PaymentTarget } from "./payment-dialog";
import { PatientReceipts } from "./patient-receipts";
import { PaymentsTable } from "./payments-table";

function CancelDialog({ bill, open, onClose }: { bill: BillDetail; open: boolean; onClose: () => void }) {
  const cancel = useCancelBill(bill.id);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<z.input<typeof cancelSchema>, unknown, z.output<typeof cancelSchema>>({ resolver: zodResolver(cancelSchema), defaultValues: { reason: "" } });
  const onSubmit = handleSubmit(({ reason }) =>
    cancel.mutate(
      { version: bill.version, reason },
      {
        onSuccess: () => {
          onClose();
          toast(bill.billNumber ? `${bill.billNumber} cancelled` : "Draft bill cancelled");
        },
      },
    ),
  );
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={bill.billNumber ? `Cancel ${bill.billNumber}?` : "Cancel this draft?"}
      description="The bill is kept, marked cancelled with your reason. It can no longer take payments."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Keep the bill
          </Button>
          <Button variant="danger" type="submit" form="cancel-form" disabled={cancel.isPending}>
            {cancel.isPending ? "Cancelling…" : "Cancel bill"}
          </Button>
        </>
      }
    >
      <form id="cancel-form" onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
        {cancel.error && (
          <Alert tone="critical" title="Not cancelled">
            {cancel.error.message}
          </Alert>
        )}
        <Field label="Reason" htmlFor="cancel-reason" required error={errors.reason?.message}>
          <Input id="cancel-reason" invalid={!!errors.reason} {...register("reason")} />
        </Field>
      </form>
    </Dialog>
  );
}

// Lowers what the patient owes on a final bill, e.g. a service charged but not given. Money
// already paid goes back as a refund instead.
function CreditNoteDialog({ bill, open, onClose }: { bill: BillDetail; open: boolean; onClose: () => void }) {
  const { hospital } = useSessionInfo();
  const issue = useIssueCreditNote();
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CreditNoteFormInput, unknown, CreditNoteFormValues>({ resolver: zodResolver(creditNoteSchema), defaultValues: { amount: "", reason: "" } });
  const close = () => {
    reset();
    issue.reset();
    onClose();
  };
  const onSubmit = handleSubmit(({ amount, reason }) =>
    issue.mutate(
      { billId: bill.id, amountMinor: amount, reason, version: bill.version },
      {
        onSuccess: (note) => {
          toast(`Credit note ${note.creditNoteNumber} issued`);
          close();
        },
      },
    ),
  );
  return (
    <Dialog
      open={open}
      onClose={close}
      title={`Issue a credit note on ${bill.billNumber}`}
      description={`The bill stays as printed; the credit note lowers what is due. Up to ${formatMoney(bill.patientDueMinor, hospital.currency)} can be credited.`}
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" form="credit-form" disabled={issue.isPending}>
            Issue credit note
          </Button>
        </>
      }
    >
      <form id="credit-form" onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
        {issue.error && (
          <Alert tone="critical" title="Not issued">
            {issue.error.message}
          </Alert>
        )}
        <Field label={`Amount (${hospital.currency})`} htmlFor="credit-amount" required error={errors.amount?.message}>
          <Input id="credit-amount" inputMode="decimal" className="font-mono" invalid={!!errors.amount} {...register("amount")} />
        </Field>
        <Field label="Reason" htmlFor="credit-reason" required error={errors.reason?.message} hint="Printed on the credit note">
          <Input id="credit-reason" invalid={!!errors.reason} {...register("reason")} />
        </Field>
      </form>
    </Dialog>
  );
}

// A short insurance settlement: everything still unpaid, the payer's share included, goes as one
// credit note. Only a discount approver can do it.
function WriteOffDialog({ bill, open, onClose }: { bill: BillDetail; open: boolean; onClose: () => void }) {
  const { hospital } = useSessionInfo();
  const writeOff = useWriteOffBalance();
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<WriteOffFormValues>({ resolver: zodResolver(writeOffSchema), defaultValues: { reason: "" } });
  const close = () => {
    reset();
    writeOff.reset();
    onClose();
  };
  const onSubmit = handleSubmit(({ reason }) =>
    writeOff.mutate(
      { billId: bill.id, reason, version: bill.version },
      {
        onSuccess: (note) => {
          toast(`Balance written off as ${note.creditNoteNumber}`);
          close();
        },
      },
    ),
  );
  return (
    <Dialog
      open={open}
      onClose={close}
      title={`Write off the balance of ${bill.billNumber}`}
      description={`${formatMoney(bill.dueMinor, hospital.currency)} is still unpaid. It is written off as a credit note and the bill is closed.`}
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" form="write-off-form" disabled={writeOff.isPending}>
            Write off balance
          </Button>
        </>
      }
    >
      <form id="write-off-form" onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
        {writeOff.error && (
          <Alert tone="critical" title="Not written off">
            {writeOff.error.message}
          </Alert>
        )}
        <Field label="Reason" htmlFor="write-off-reason" required error={errors.reason?.message} hint="For example: insurer settled short, claim number">
          <Input id="write-off-reason" invalid={!!errors.reason} {...register("reason")} />
        </Field>
      </form>
    </Dialog>
  );
}

// Finalising numbers the bill and locks it, so it asks first, with the patient and the total.
function FinaliseConfirm({ bill, open, onClose, onConfirm, pending }: { bill: BillDetail; open: boolean; onClose: () => void; onConfirm: () => void; pending: boolean }) {
  const { hospital } = useSessionInfo();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Finalise this bill?"
      description="It gets its bill number and can no longer be edited."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={pending}
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            Confirm finalise
          </Button>
        </>
      }
    >
      <p>
        {bill.patient.fullName} ({bill.patient.mrn}), total <span className="font-mono">{formatMoney(bill.totalMinor, hospital.currency)}</span>.
      </p>
    </Dialog>
  );
}

function DraftBill({ bill, onFinalised }: { bill: BillDetail; onFinalised: (bill: BillDetail) => void }) {
  const [confirming, setConfirming] = useState(false);
  const update = useUpdateBill(bill.id);
  const finalise = useFinaliseBill(bill.id);
  const canApprove = usePermission("billing.discount.approve");
  const needsApproval = bill.discountMinor > 0 && !canApprove;
  // An inpatient running bill is finalised at discharge, from the admission.
  const runningBill = bill.source === "IPD";
  return (
    <>
      {finalise.error && (
        <Alert tone="critical" title="Not finalised">
          {finalise.error.message}
        </Alert>
      )}
      {needsApproval && (
        <Alert tone="warning" title="Discount needs approval">
          This bill has a discount. Someone who approves discounts must finalise it.
        </Alert>
      )}
      <FinaliseConfirm bill={bill} open={confirming} onClose={() => setConfirming(false)} pending={finalise.isPending} onConfirm={() => void finalise.mutateAsync(bill.version).then((b) => { toast(`${b.billNumber} finalised`); onFinalised(b); }, () => {})} />
      <BillPackageControl bill={bill} />
      <BillEditor
        key={bill.version}
        initial={{ lines: linesOf(bill), discountReason: bill.discountReason, note: bill.note }}
        submitLabel="Save changes"
        submitting={update.isPending}
        onSubmit={(body, { onError }) => update.mutate({ ...body, version: bill.version }, { onSuccess: () => toast("Draft bill saved"), onError })}
        extraActions={({ dirty }) =>
          !runningBill && (
            <>
              <Button
                variant="secondary"
                disabled={finalise.isPending || needsApproval || bill.items.length === 0 || dirty}
                aria-describedby={dirty ? "finalise-unsaved" : undefined}
                onClick={() => setConfirming(true)}
              >
                <BadgeCheck size={18} aria-hidden /> Finalise bill
              </Button>
              {/* Finalise locks the saved bill; edits on screen would be lost without a word. */}
              {dirty && (
                <span id="finalise-unsaved" className="self-center text-label text-ink-muted">
                  Save your changes before finalising.
                </span>
              )}
            </>
          )
        }
      />
    </>
  );
}

// A discount approver without billing.bills.create can finalise a draft but not change it.
function FinaliseDraft({ bill, onFinalised }: { bill: BillDetail; onFinalised: (bill: BillDetail) => void }) {
  const finalise = useFinaliseBill(bill.id);
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      {finalise.error && (
        <Alert tone="critical" title="Not finalised">
          {finalise.error.message}
        </Alert>
      )}
      <div>
        <Button
          variant="secondary"
          disabled={finalise.isPending || bill.items.length === 0}
          onClick={() => setConfirming(true)}
        >
          <BadgeCheck size={18} aria-hidden /> Finalise bill
        </Button>
        <FinaliseConfirm bill={bill} open={confirming} onClose={() => setConfirming(false)} pending={finalise.isPending} onConfirm={() => void finalise.mutateAsync(bill.version).then((b) => { toast(`${b.billNumber} finalised`); onFinalised(b); }, () => {})} />
      </div>
    </div>
  );
}

function BillLines({ bill }: { bill: BillDetail }) {
  const { hospital } = useSessionInfo();
  const columns: Column<BillItem>[] = [
    {
      key: "service",
      header: "Service",
      cell: (i) => (
        <span>
          {i.name}
          {i.includedInPackage && <> <StatusPill tone="info">In package</StatusPill></>}
        </span>
      ),
    },
    { key: "qty", header: "Qty", numeric: true, cell: (i) => i.quantity },
    { key: "price", header: "Price", numeric: true, cell: (i) => formatMoney(i.unitPriceMinor, hospital.currency) },
    { key: "discount", header: "Discount", numeric: true, cell: (i) => (i.discountMinor > 0 ? formatMoney(i.discountMinor, hospital.currency) : "—") },
    { key: "tax", header: "Tax", numeric: true, cell: (i) => (i.taxMinor > 0 ? `${formatMoney(i.taxMinor, hospital.currency)} (${formatRate(i.taxRateBasisPoints)})` : "—") },
    { key: "total", header: "Amount", numeric: true, cell: (i) => formatMoney(i.totalMinor, hospital.currency) },
  ];
  const final = bill.status === "FINAL";
  // An inpatient bill reads by head (room, doctor, medicines ...), each with its subtotal.
  const byHead = bill.source === "IPD" && bill.heads.length > 0;
  return (
    <>
    <Card title="Services">
      <div className="flex flex-col gap-4">
        {byHead ? (
          groupByHead(bill.items, bill.heads).map((g) => (
            <section key={g.head} aria-label={g.label} className="flex flex-col gap-2">
              <div className="flex items-baseline justify-between gap-4">
                <h3 className="text-label font-semibold">{g.label}</h3>
                <p className="font-mono text-label">
                  <span className="sr-only">Subtotal </span>
                  {formatMoney(bill.heads.find((h) => h.head === g.head)!.totalMinor, hospital.currency)}
                </p>
              </div>
              <DataTable caption={`${g.label} on the bill`} columns={columns} rows={g.items} rowKey={(i) => i.id} />
            </section>
          ))
        ) : (
          <DataTable caption="Services on the bill" columns={columns} rows={bill.items} rowKey={(i) => i.id} />
        )}
        <div className="flex flex-wrap justify-between gap-4">
          <div className="text-label text-ink-muted">
            {bill.discountReason && (
              <p>
                Discount: {bill.discountReason}
                {bill.discountApprovedBy?.name ? `, approved by ${bill.discountApprovedBy.name}` : ""}
              </p>
            )}
            {bill.note && <p>Note: {billNoteText(bill.note)}</p>}
            {bill.tariff && (
              <p>
                Tariff: {bill.tariff.name}
                {bill.tariffOverrideReason ? ` (chosen instead of the category tariff: ${bill.tariffOverrideReason})` : ""}
              </p>
            )}
          </div>
          <BillTotals
            totals={{
              ...bill,
              paidMinor: final ? bill.paidMinor : undefined,
              dueMinor: final ? bill.dueMinor : undefined,
              patientDueMinor: final ? bill.patientDueMinor : undefined,
              payer: bill.payer.kind !== "SELF" ? { name: bill.payer.name ?? PAYER_KIND_LABELS[bill.payer.kind], shareMinor: bill.payer.shareMinor } : undefined,
            }}
          />
        </div>
      </div>
    </Card>
    {byHead && (
      <Card title="Summary by head" description="What each head of the stay comes to, and who pays what.">
        <BillHeadSummary heads={bill.heads} payable={bill.payable} payerName={bill.payer.kind !== "SELF" ? (bill.payer.name ?? PAYER_KIND_LABELS[bill.payer.kind]) : null} final={final} />
      </Card>
    )}
    </>
  );
}

export function BillDetailPage({ billId }: { billId: string }) {
  const { hospital } = useSessionInfo();
  const bill = useBill(billId);
  const showLoading = useMinimumLoading(bill.isPending);
  const canMake = usePermission("billing.bills.create");
  const canTake = usePermission("billing.payments.record");
  const canCancelFinal = usePermission("billing.bills.cancel");
  const canApproveDiscount = usePermission("billing.discount.approve");
  const canCredit = usePermission("billing.credit_notes.create");
  const canLink = usePermission("billing.payment_links.manage");
  const canSeePatient = usePermission("patients.read");
  const [crediting, setCrediting] = useState(false);
  const [writingOff, setWritingOff] = useState(false);
  const [paying, setPaying] = useState<PaymentTarget | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const account = usePatientAccount(bill.data?.patient.id ?? "", bill.data?.status === "FINAL" || bill.data?.source === "IPD");

  if (showLoading || bill.isPending) return <PageSkeleton />;
  if (bill.isError) {
    const missing = bill.error instanceof ApiError && bill.error.status === 404;
    return (
      <Alert tone={missing ? "warning" : "critical"} title={missing ? "Bill not found" : "Bill could not load"}>
        {missing ? "Go back to Bills and search again." : bill.error.message}
      </Alert>
    );
  }

  const b = bill.data;
  const status = BILL_STATUS[b.status];
  const target = (kind: PaymentTarget["kind"]): PaymentTarget => ({
    kind,
    patientId: b.patient.id,
    bill: { id: b.id, billNumber: b.billNumber, dueMinor: b.dueMinor, paidMinor: b.paidMinor },
    depositBalanceMinor: account.data?.depositBalanceMinor ?? 0,
  });
  // The desk collects right after finalising, without a second hunt for the button.
  const takePayment = (done: BillDetail) => {
    if (!canTake || done.dueMinor <= 0) return;
    setPaying({ ...target("PAYMENT"), bill: { id: done.id, billNumber: done.billNumber, dueMinor: done.dueMinor, paidMinor: done.paidMinor } });
  };
  // A running inpatient bill takes no payment of its own: what the family pays during the stay is held as
  // the patient's deposit and used on this bill at discharge.
  const running = b.source === "IPD" && b.status === "DRAFT";
  const depositTarget: PaymentTarget = { kind: "DEPOSIT", patientId: b.patient.id, bill: null, depositBalanceMinor: account.data?.depositBalanceMinor ?? 0 };
  const canCancel = b.source !== "IPD" && (b.status === "DRAFT" ? canMake : b.status === "FINAL" && canCancelFinal && b.paidMinor === 0);

  return (
    <>
      <PatientHeader patientId={b.patient.id} />
      <PageHeader
        title={b.billNumber ?? (b.status === "CANCELLED" ? "Cancelled bill" : "Draft bill")}
        description={`${b.patient.fullName} · ${b.patient.mrn} · started ${formatDateTime(b.createdAt, hospital.timezone)}${b.stay ? ` · ${[b.stay.doctorName, b.stay.departmentName].filter(Boolean).join(", ")}${b.stay.doctorName || b.stay.departmentName ? " · " : ""}admitted ${formatDateTime(b.stay.admittedAt, hospital.timezone)}${b.stay.dischargedAt ? `, discharged ${formatDateTime(b.stay.dischargedAt, hospital.timezone)}` : ""}` : ""}`}
        actions={
          <>
            {running && canTake && (
              <Button onClick={() => setPaying(depositTarget)}>
                <Wallet size={18} aria-hidden /> Record payment
              </Button>
            )}
            {b.status === "FINAL" && canTake && b.dueMinor > 0 && (
              <Button onClick={() => setPaying(target("PAYMENT"))}>
                <Wallet size={18} aria-hidden /> Take payment
              </Button>
            )}
            {b.status === "FINAL" && canTake && b.paidMinor > 0 && (
              <Button variant="secondary" onClick={() => setPaying(target("REFUND"))}>
                <Undo2 size={18} aria-hidden /> Ask for refund
              </Button>
            )}
            {b.status === "FINAL" && canCredit && b.patientDueMinor > 0 && (
              <Button variant="secondary" onClick={() => setCrediting(true)}>
                <FileMinus size={18} aria-hidden /> Issue credit note
              </Button>
            )}
            {b.status === "FINAL" && canApproveDiscount && b.dueMinor > 0 && (
              <Button variant="secondary" onClick={() => setWritingOff(true)}>
                <FileMinus size={18} aria-hidden /> Write off balance
              </Button>
            )}
            {(b.status !== "DRAFT" || running) && (
              <Link href={`/billing/${b.id}/print`} className={buttonClass("secondary")}>
                <Printer size={18} aria-hidden /> {running ? "Print interim bill" : "Print bill"}
              </Link>
            )}
            {canCancel && (
              <Button variant="ghost" onClick={() => setCancelling(true)}>
                <Ban size={18} aria-hidden /> Cancel bill
              </Button>
            )}
          </>
        }
      />
      <p className="flex flex-wrap items-center gap-2">
        <StatusPill tone={running ? "info" : status.tone}>{running ? "Running" : status.label}</StatusPill>
        <StatusPill tone="neutral">{billSourceLabel(b)}</StatusPill>
        {b.payer.kind !== "SELF" && <StatusPill tone="info">{b.payer.name ?? PAYER_KIND_LABELS[b.payer.kind]} pays {formatMoney(b.payer.shareMinor, hospital.currency)}</StatusPill>}
        {b.status === "FINAL" && b.dueMinor > 0 && <StatusPill tone="warning">{formatMoney(b.dueMinor, hospital.currency)} due</StatusPill>}
        {b.status === "FINAL" && b.dueMinor === 0 && <StatusPill tone="success">Paid in full</StatusPill>}
        {canSeePatient && (
          <Link href={`/patients/${b.patient.id}`} className="text-primary hover:underline">
            Open patient record
          </Link>
        )}
      </p>
      {b.source === "IPD" && b.status === "DRAFT" && (
        <Alert tone="info" title="Running bill of an inpatient stay">
          It is finalised at discharge, from the admission, with the room charges. Money the family pays meanwhile is recorded with Record payment, held as a deposit and used on this bill at discharge.
        </Alert>
      )}
      {b.status === "CANCELLED" && (
        <Alert tone="info" title="Cancelled">
          {b.cancelledBy?.name ? `By ${b.cancelledBy.name}` : "Cancelled"}
          {b.cancelledAt ? ` on ${formatDateTime(b.cancelledAt, hospital.timezone)}` : ""}: {b.cancelReason}
        </Alert>
      )}
      {b.status === "DRAFT" && canMake ? <DraftBill bill={b} onFinalised={takePayment} /> : <BillLines bill={b} />}
      {b.status === "DRAFT" && !canMake && canApproveDiscount && b.source !== "IPD" && <FinaliseDraft bill={b} onFinalised={takePayment} />}
      {running && (
        <Card title="Receipts" description="Every deposit and payment taken for this patient, on any day. Each one has its own receipt to print.">
          <PatientReceipts patientId={b.patient.id} />
        </Card>
      )}
      {b.status !== "DRAFT" && (
        <Card title="Receipts" description="Payments and refunds on this bill. Receipts are never edited; a mistake is put right with a refund.">
          <PaymentsTable caption="Receipts on this bill" payments={b.payments} />
        </Card>
      )}
      {b.status === "FINAL" && (canLink || b.patientDueMinor > 0) && <PaymentLinksCard bill={b} canManage={canLink} />}
      <PaymentDialog target={paying} onClose={() => setPaying(null)} />
      <CancelDialog bill={b} open={cancelling} onClose={() => setCancelling(false)} />
      {b.status === "FINAL" && <CreditNoteDialog bill={b} open={crediting} onClose={() => setCrediting(false)} />}
      {b.status === "FINAL" && <WriteOffDialog bill={b} open={writingOff} onClose={() => setWritingOff(false)} />}
    </>
  );
}
