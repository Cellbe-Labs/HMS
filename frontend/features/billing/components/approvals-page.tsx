"use client";

import Link from "next/link";
import { useState } from "react";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { Card } from "@/shared/components/card";
import { DataTable, type Column } from "@/shared/components/data-table";
import { Dialog } from "@/shared/components/dialog";
import { Field, Input } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { StatusPill } from "@/shared/components/status-pill";
import { usePermission } from "@/shared/hooks/use-permission";
import { formatDateTime, formatMoney } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { billingApi } from "../api/billing-api";
import { useApprovals, useFinaliseBill, useRefundDecision } from "../hooks/use-billing";
import { PAYMENT_MODE_LABELS, REFUND_STATUS, type DiscountApproval, type RefundRequest } from "../types";

// What waits for a second person: refund requests (approve, then pay out) and bills with a
// discount (approving finalises the bill, recorded under the approver's name).
export function ApprovalsPage() {
  const { hospital, userId } = useSessionInfo();
  const canApproveRefund = usePermission("billing.refunds.approve");
  const canPayRefund = usePermission("billing.refunds.create");
  const canApproveDiscount = usePermission("billing.discount.approve");
  const approvals = useApprovals();
  const decide = useRefundDecision();
  const [rejecting, setRejecting] = useState<RefundRequest | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const run = (action: "approve" | "reject" | "pay", r: RefundRequest, why?: string) => {
    setError(null);
    decide.mutate(
      { action, id: r.id, version: r.version, reason: why },
      {
        onSuccess: () => {
          toast(action === "approve" ? "Refund approved" : action === "pay" ? "Refund paid out" : "Refund rejected");
          setRejecting(null);
          setReason("");
        },
        onError: (e) => setError(e.message),
      },
    );
  };

  const refundColumns: Column<RefundRequest>[] = [
    { key: "at", header: "Asked", cell: (r) => <span className="font-mono text-label whitespace-nowrap">{formatDateTime(r.requestedAt, hospital.timezone)}</span> },
    { key: "patient", header: "Patient", cell: (r) => r.patient.fullName },
    { key: "bill", header: "For", cell: (r) => (r.billNumber ? <span className="font-mono">{r.billNumber}</span> : "Deposit") },
    { key: "amount", header: "Amount", numeric: true, cell: (r) => formatMoney(r.amountMinor, hospital.currency) },
    { key: "mode", header: "Paid back by", cell: (r) => PAYMENT_MODE_LABELS[r.mode] },
    { key: "reason", header: "Reason", cell: (r) => r.reason },
    { key: "by", header: "Asked by", cell: (r) => r.requestedBy?.name ?? "Unknown" },
    { key: "status", header: "Status", cell: (r) => <StatusPill tone={REFUND_STATUS[r.status].tone}>{REFUND_STATUS[r.status].label}</StatusPill> },
  ];

  return (
    <div className="grid gap-6">
      <PageHeader title="Approvals" description="Refunds and discounted bills that need a second person before money moves." />
      {error && <Alert tone="critical" title="Not done">{error}</Alert>}
      {canApproveRefund && (
        <Card title="Refund requests" description="The person who asked cannot approve their own request.">
          <DataTable
            caption="Refund requests waiting"
            columns={refundColumns}
            rows={approvals.data?.refunds}
            rowKey={(r) => r.id}
            loading={approvals.isPending}
            error={approvals.error?.message}
            emptyMessage="No refunds waiting."
            actionsHeader="Action"
            actions={(r) => (
              <div className="flex flex-wrap gap-2">
                {r.status === "REQUESTED" && (
                  <Button size="sm" disabled={r.requestedBy?.id === userId || decide.isPending} onClick={() => run("approve", r)} title={r.requestedBy?.id === userId ? "You asked for this refund" : undefined}>
                    Approve
                  </Button>
                )}
                {r.status === "APPROVED" && canPayRefund && (
                  <Button size="sm" disabled={decide.isPending} onClick={() => run("pay", r)}>
                    Pay out
                  </Button>
                )}
                <Button size="sm" variant="secondary" disabled={decide.isPending} onClick={() => setRejecting(r)}>
                  Reject
                </Button>
              </div>
            )}
          />
        </Card>
      )}
      {canApproveDiscount && <DiscountQueue discounts={approvals.data?.discounts} loading={approvals.isPending} />}
      <Dialog
        open={rejecting !== null}
        onClose={() => setRejecting(null)}
        title="Reject this refund?"
        footer={
          <>
            <Button variant="secondary" onClick={() => setRejecting(null)}>
              Cancel
            </Button>
            <Button variant="danger" disabled={reason.trim().length === 0 || decide.isPending} onClick={() => rejecting && run("reject", rejecting, reason.trim())}>
              Reject refund
            </Button>
          </>
        }
      >
        <Field label="Reason" htmlFor="reject-reason" required>
          <Input id="reject-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </Dialog>
    </div>
  );
}

function DiscountQueue({ discounts, loading }: { discounts: DiscountApproval[] | undefined; loading: boolean }) {
  const { hospital } = useSessionInfo();
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const approvals = useApprovals();
  const columns: Column<DiscountApproval>[] = [
    { key: "at", header: "Made", cell: (d) => <span className="font-mono text-label whitespace-nowrap">{formatDateTime(d.requestedAt, hospital.timezone)}</span> },
    { key: "patient", header: "Patient", cell: (d) => d.patient.fullName },
    { key: "total", header: "Total", numeric: true, cell: (d) => formatMoney(d.totalMinor, hospital.currency) },
    { key: "discount", header: "Discount", numeric: true, cell: (d) => formatMoney(d.discountMinor, hospital.currency) },
    { key: "reason", header: "Reason", cell: (d) => d.discountReason ?? "None given" },
    { key: "by", header: "Made by", cell: (d) => d.requestedBy?.name ?? "Unknown" },
  ];
  return (
    <Card title="Discounted bills" description="Approving finalises the bill under your name. To refuse a discount, open the bill and change it.">
      {error && <Alert tone="critical" title="Not approved">{error}</Alert>}
      <DataTable
        caption="Draft bills with a discount"
        columns={columns}
        rows={discounts}
        rowKey={(d) => d.id}
        loading={loading}
        emptyMessage="No discounted bills waiting."
        actionsHeader="Action"
        actions={(d) => (
          <div className="flex flex-wrap gap-2">
            <FinaliseButton discount={d} busy={busyId === d.id} onStart={() => { setBusyId(d.id); setError(null); }} onError={(m) => { setError(m); setBusyId(null); }} onDone={() => { setBusyId(null); void approvals.refetch(); }} />
            <Link href={`/billing/${d.id}`} className="inline-flex items-center px-2 text-primary hover:underline">
              Open bill
            </Link>
          </div>
        )}
      />
    </Card>
  );
}

function FinaliseButton({ discount, busy, onStart, onError, onDone }: { discount: DiscountApproval; busy: boolean; onStart: () => void; onError: (message: string) => void; onDone: () => void }) {
  const finalise = useFinaliseBill(discount.id);
  return (
    <Button
      size="sm"
      disabled={busy || finalise.isPending}
      onClick={() => {
        onStart();
        finalise.mutate(discount.version, {
          onSuccess: () => {
            toast("Discount approved: bill finalised");
            onDone();
          },
          onError: (e) => onError(e.message),
        });
      }}
    >
      Approve
    </Button>
  );
}
