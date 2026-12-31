"use client";

import { useState } from "react";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { DataTable, type Column } from "@/shared/components/data-table";
import { DatePicker } from "@/shared/components/date-picker";
import { Field, Select } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { StatusPill } from "@/shared/components/status-pill";
import { usePermission } from "@/shared/hooks/use-permission";
import { formatDay, formatMoney, todayIn } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { usePharmacyPostings, usePostPharmacyPending } from "../hooks/use-accounts";
import { DOCUMENT_LABELS, type PharmacyPostingRow } from "../types";

function daysAgo(day: string, days: number) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

export function PharmacyPostingsPage() {
  const canPost = usePermission("accounts.post");
  const today = todayIn(useSessionInfo().hospital.timezone);
  const [from, setFrom] = useState(daysAgo(today, 6));
  const [to, setTo] = useState(today);
  const [status, setStatus] = useState<"" | "POSTED" | "PENDING">("");
  const query = usePharmacyPostings(from, to);
  const post = usePostPharmacyPending();
  const [error, setError] = useState<string | null>(null);
  const data = query.data;
  const rows = (data?.rows ?? []).filter((r) => status === "" || r.status === status);

  const columns: Column<PharmacyPostingRow>[] = [
    { key: "day", header: "Date", cell: (r) => <span className="font-mono">{formatDay(r.day)}</span> },
    { key: "type", header: "Document", cell: (r) => DOCUMENT_LABELS[r.type] },
    { key: "number", header: "Number", cell: (r) => <span className="font-mono">{r.documentNumber}</span> },
    { key: "total", header: "Amount", numeric: true, cell: (r) => <span className="font-mono">{formatMoney(r.totalMinor)}</span> },
    { key: "gst", header: "GST", numeric: true, cell: (r) => <span className="font-mono">{r.taxMinor ? formatMoney(r.taxMinor) : ""}</span> },
    { key: "status", header: "Books", cell: (r) => <StatusPill tone={r.status === "POSTED" ? "success" : "warning"}>{r.status === "POSTED" ? "Posted" : "Pending"}</StatusPill> },
    { key: "voucher", header: "Voucher", cell: (r) => (r.voucher ? <span className="font-mono">{r.voucher.voucherNumber}{r.voucher.source === "DAY_END" ? " (day-end)" : ""}</span> : "") },
  ];

  const submit = () => {
    setError(null);
    post.mutate(
      { from, to },
      {
        onSuccess: (r) => toast(r.remainingCount > 0 ? `Posted ${r.postedCount} documents; ${r.remainingCount} still pending, post again` : `Posted ${r.postedCount} documents`),
        onError: (e) => setError(e.message),
      },
    );
  };

  return (
    <>
      <PageHeader
        title="Pharmacy postings"
        description="Each walk-in counter sale, return, medicines received, supplier credit and stock written off, and whether the books have it. Sales to patients are on their bill, which billing posts. Supplier payments post as they are made."
      />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="From" htmlFor="pp-from">
          <DatePicker id="pp-from" max={to} className="font-mono" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="To" htmlFor="pp-to">
          <DatePicker id="pp-to" max={today} className="font-mono" value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
        <Field label="Show" htmlFor="pp-status">
          <Select id="pp-status" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
            <option value="">All</option>
            <option value="PENDING">Pending</option>
            <option value="POSTED">Posted</option>
          </Select>
        </Field>
        {data && <StatusPill tone={data.pendingCount > 0 ? "warning" : "success"}>{data.pendingCount > 0 ? `${data.pendingCount} pending, ${formatMoney(data.pendingMinor)}` : "All posted"}</StatusPill>}
        {canPost && (
          <Button onClick={submit} disabled={post.isPending || !data || data.pendingCount === 0}>
            {post.isPending ? "Posting" : "Post pending"}
          </Button>
        )}
      </div>
      {error && (
        <Alert tone="warning" title="Not posted">
          {error}
        </Alert>
      )}
      <DataTable caption="Pharmacy documents and their posting status" columns={columns} rows={data ? rows : undefined} rowKey={(r) => `${r.type}:${r.documentId}`} loading={query.isPending} error={query.error?.message} emptyMessage="No pharmacy documents in these dates." />
    </>
  );
}
