"use client";

import { Ban, BadgeCheck, Link2 } from "lucide-react";
import { useState } from "react";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { Card } from "@/shared/components/card";
import { DataTable, type Column } from "@/shared/components/data-table";
import { Dialog } from "@/shared/components/dialog";
import { Field, Input, Select } from "@/shared/components/field";
import { StatusPill } from "@/shared/components/status-pill";
import { formatDateTime, formatMoney } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { useCancelPaymentLink, useCreatePaymentLink, useMarkPaymentLinkPaid, usePaymentLinks } from "../hooks/use-billing";
import { PAYMENT_LINK_MODES, PAYMENT_LINK_STATUS, PAYMENT_MODE_LABELS, type BillDetail, type PaymentLink, type PaymentLinkMode } from "../types";

// Staff saw the money arrive (gateway off): records a normal receipt on the bill for the link amount.
function MarkPaidDialog({ bill, link, onClose }: { bill: BillDetail; link: PaymentLink; onClose: () => void }) {
  const { hospital } = useSessionInfo();
  const markPaid = useMarkPaymentLinkPaid(bill.id);
  const [mode, setMode] = useState<PaymentLinkMode>("UPI");
  const [reference, setReference] = useState("");
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Mark ${formatMoney(link.amountMinor, hospital.currency)} paid`}
      description={`Records a receipt on ${bill.billNumber} for the link amount and closes the link.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={markPaid.isPending}
            onClick={() =>
              markPaid.mutate(
                { id: link.id, mode, reference: reference.trim() || null, version: link.version },
                {
                  onSuccess: () => {
                    toast("Payment recorded");
                    onClose();
                  },
                },
              )
            }
          >
            Record payment
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {markPaid.error && (
          <Alert tone="critical" title="Not recorded">
            {markPaid.error.message}
          </Alert>
        )}
        <Field label="Paid by" htmlFor="link-mode">
          <Select id="link-mode" value={mode} onChange={(e) => setMode(e.target.value as PaymentLinkMode)}>
            {PAYMENT_LINK_MODES.map((m) => (
              <option key={m} value={m}>
                {PAYMENT_MODE_LABELS[m]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Reference (optional)" htmlFor="link-ref" hint="UPI or bank transaction number">
          <Input id="link-ref" className="font-mono" maxLength={60} value={reference} onChange={(e) => setReference(e.target.value)} />
        </Field>
      </div>
    </Dialog>
  );
}

// Online payment links for what the patient owes on a final bill (decision 0021). With the
// gateway off a link is kept as not sent; staff share the amount and mark it paid by hand.
export function PaymentLinksCard({ bill, canManage }: { bill: BillDetail; canManage: boolean }) {
  const { hospital } = useSessionInfo();
  const links = usePaymentLinks(bill.id);
  const create = useCreatePaymentLink(bill.id);
  const cancel = useCancelPaymentLink(bill.id);
  const [paying, setPaying] = useState<PaymentLink | null>(null);
  const rows = links.data?.data;
  const hasOpen = rows?.some((l) => l.status === "CREATED") ?? false;
  const error = create.error ?? cancel.error;

  const columns: Column<PaymentLink>[] = [
    { key: "amount", header: "Amount", numeric: true, cell: (l) => <span className="font-mono">{formatMoney(l.amountMinor, hospital.currency)}</span> },
    {
      key: "status",
      header: "Status",
      cell: (l) => (
        <span className="flex flex-col gap-1">
          <StatusPill tone={PAYMENT_LINK_STATUS[l.status].tone}>{PAYMENT_LINK_STATUS[l.status].label}</StatusPill>
          {l.status === "CREATED" && l.provider === "none" && <span className="text-caption text-ink-muted">Not sent: online payment is off</span>}
        </span>
      ),
    },
    { key: "made", header: "Made", cell: (l) => <span className="font-mono">{formatDateTime(l.createdAt, hospital.timezone)}</span> },
    {
      key: "expires",
      header: "Expires or closed",
      cell: (l) => <span className="font-mono">{formatDateTime(l.paidAt ?? l.cancelledAt ?? l.expiresAt, hospital.timezone)}</span>,
    },
    { key: "url", header: "Link", cell: (l) => (l.url ? <a className="text-primary hover:underline" href={l.url} target="_blank" rel="noreferrer">Open link</a> : <span className="text-ink-muted">None</span>) },
  ];

  return (
    <Card
      title="Online payment links"
      description={links.data && !links.data.gatewayEnabled ? "Online payment is switched off. A link is kept as not sent; mark it paid when the money arrives." : "Links for the patient to pay what they owe online."}
    >
      <div className="flex flex-col gap-3">
        {error && (
          <Alert tone="critical" title="Not done">
            {error.message}
          </Alert>
        )}
        {canManage && bill.patientDueMinor > 0 && !hasOpen && (
          <div>
            <Button variant="secondary" disabled={create.isPending} onClick={() => create.mutate({}, { onSuccess: () => toast("Payment link made") })}>
              <Link2 size={18} aria-hidden /> Make payment link for {formatMoney(bill.patientDueMinor, hospital.currency)}
            </Button>
          </div>
        )}
        <DataTable
          caption="Payment links on this bill"
          columns={columns}
          rows={rows}
          rowKey={(l) => l.id}
          loading={links.isPending}
          error={links.error?.message}
          emptyMessage="No payment links on this bill."
          actions={
            canManage
              ? (l) =>
                  l.status === "CREATED" ? (
                    <span className="flex gap-1">
                      <Button size="sm" variant="ghost" onClick={() => setPaying(l)}>
                        <BadgeCheck size={16} aria-hidden /> Mark paid
                      </Button>
                      <Button size="sm" variant="ghost" disabled={cancel.isPending} onClick={() => cancel.mutate({ id: l.id, version: l.version }, { onSuccess: () => toast("Payment link cancelled") })}>
                        <Ban size={16} aria-hidden /> Cancel link
                      </Button>
                    </span>
                  ) : null
              : undefined
          }
        />
      </div>
      {paying && <MarkPaidDialog bill={bill} link={paying} onClose={() => setPaying(null)} />}
    </Card>
  );
}
