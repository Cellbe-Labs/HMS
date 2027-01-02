"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { Combobox } from "@/shared/components/combobox";
import { DataTable, type Column } from "@/shared/components/data-table";
import { Dialog } from "@/shared/components/dialog";
import { Field, Input, Select } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { SearchInput } from "@/shared/components/search-input";
import { StatusPill } from "@/shared/components/status-pill";
import { useListState } from "@/shared/hooks/use-list-state";
import { usePermission } from "@/shared/hooks/use-permission";
import { formatDate, formatMoney } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { useWitnesses } from "../hooks/use-pharmacy";
import { useNearExpiry, useNearExpiryRules, useSaveRules, useSetMarkdown, useWriteOff } from "../hooks/use-stock-control";
import type { PharmacyNearExpiryRow } from "../stock-control-types";

// Stock close to expiry (window per medicine category) or already expired, with markdown and bulk write-off.
export function NearExpiryPage() {
  const { hospital } = useSessionInfo();
  const canManage = usePermission("pharmacy.stores.manage");
  const startView = useSearchParams().get("view") === "expired" ? "expired" : "near";
  const list = useListState({ filters: { view: startView } });
  const view = list.filters.view === "expired" ? "expired" : "near";
  const stock = useNearExpiry({ ...list.query, view });
  const markdown = useSetMarkdown();
  const writeOff = useWriteOff();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [marking, setMarking] = useState<PharmacyNearExpiryRow | null>(null);
  const [percent, setPercent] = useState("");
  const [percentError, setPercentError] = useState<string | undefined>();
  const [writing, setWriting] = useState(false);
  const [reason, setReason] = useState("Expired");
  const [witnessSearch, setWitnessSearch] = useState("");
  const [witnessId, setWitnessId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const witnesses = useWitnesses(witnessSearch);
  const money = (m: number) => formatMoney(m, hospital.currency);
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const needsWitness = (stock.data?.data ?? []).some((r) => picked.has(r.id) && r.schedule);

  const columns: Column<PharmacyNearExpiryRow>[] = [
    ...(view === "expired" && canManage ? [{ key: "pick", header: "", cell: (r: PharmacyNearExpiryRow) => <input type="checkbox" aria-label={`Select ${r.medicineName} batch ${r.batchNumber}`} checked={picked.has(r.id)} onChange={() => toggle(r.id)} /> }] : []),
    { key: "medicine", header: "Medicine", cell: (r) => <span>{r.medicineName} <span className="font-mono text-caption text-ink-muted">{r.medicineCode}</span> {r.schedule && <StatusPill tone="warning">Sch {r.schedule}</StatusPill>}</span> },
    { key: "batch", header: "Batch", cell: (r) => <span className="font-mono">{r.batchNumber}</span> },
    { key: "expiry", header: "Expires", cell: (r) => <span className="font-mono whitespace-nowrap">{formatDate(r.expiryDate, "UTC")}</span> },
    { key: "status", header: "Status", cell: (r) => (r.isExpired ? <StatusPill tone="critical">Expired</StatusPill> : r.status !== "ACTIVE" ? <StatusPill tone="critical">{r.status === "RECALLED" ? "Recalled" : "On hold"}</StatusPill> : <StatusPill tone="warning">{r.daysToExpiry === 0 ? "Expires today" : `In ${r.daysToExpiry} days`}</StatusPill>) },
    { key: "qty", header: "In stock", numeric: true, cell: (r) => r.quantity },
    { key: "value", header: "Value at cost", numeric: true, cell: (r) => money(r.costValueMinor) },
    { key: "price", header: "Price", numeric: true, cell: (r) => (r.markdownPercent > 0 ? `${money(r.markedDownPriceMinor)} (${r.markdownPercent}% off)` : money(r.sellingPriceMinor)) },
  ];

  const saveMarkdown = () => {
    if (!marking) return;
    if (!/^\d{1,2}$/.test(percent.trim()) || Number(percent) > 90) return setPercentError("Enter a whole number from 0 to 90.");
    setPercentError(undefined);
    markdown.mutate({ id: marking.id, percent: Number(percent) }, { onSuccess: () => (toast("Markdown saved"), setMarking(null)), onError: (e) => setPercentError(e.message) });
  };
  const closeWrite = () => { setWriting(false); setError(null); };
  const doWriteOff = () => {
    setError(null);
    if (!reason.trim()) return setError("Give the reason.");
    if (needsWitness && !witnessId) return setError("Choose the witness for the scheduled drug.");
    writeOff.mutate({ batchIds: [...picked], reason: reason.trim(), witnessId: witnessId || null }, { onSuccess: (r) => (toast(`Wrote off ${r.batchCount} batches`), setPicked(new Set()), closeWrite()), onError: (e) => setError(e.message) });
  };

  return (
    <>
      <PageHeader
        title="Near-expiry stock"
        description={stock.data ? `${stock.data.meta.total} batches, ${money(stock.data.summary.costValueMinor)} at cost${view === "near" ? ` (default window ${stock.data.summary.defaultDays} days)` : ""}` : "Stock close to expiry, valued at cost"}
        actions={view === "expired" && canManage && <Button variant="danger" disabled={picked.size === 0} onClick={() => setWriting(true)}>Write off selected ({picked.size})</Button>}
      />
      <DataTable
        caption="Near-expiry batches"
        columns={columns}
        rows={stock.data?.data}
        rowKey={(r) => r.id}
        loading={stock.isPending}
        busy={stock.isPlaceholderData}
        error={stock.error?.message}
        pagination={stock.data && { ...stock.data.meta, onPageChange: list.setPage }}
        emptyMessage={view === "near" ? "Nothing is inside its near-expiry window." : "No expired stock is left on the shelves."}
        actionsHeader="Actions"
        actions={(r) => (canManage && view === "near" ? <Button size="sm" variant="secondary" onClick={() => { setMarking(r); setPercentError(undefined); setPercent(String(r.markdownPercent)); }}>Set markdown</Button> : null)}
        toolbar={
          <>
            <SearchInput label="Search batches" placeholder="Medicine or batch number" value={list.search} onChange={list.setSearch} />
            <Select aria-label="Show" className="max-w-48" value={view} onChange={(e) => { setPicked(new Set()); list.setFilter("view", e.target.value); }}>
              <option value="near">Near expiry</option>
              <option value="expired">Expired</option>
            </Select>
          </>
        }
      />
      <RulesCard canManage={canManage} />
      <Dialog open={marking !== null} onClose={() => setMarking(null)} title="Set markdown" description={marking ? `${marking.medicineName}, batch ${marking.batchNumber}. Percent off the selling price; 0 clears it.` : undefined} footer={<><Button variant="secondary" onClick={() => setMarking(null)}>Cancel</Button><Button disabled={markdown.isPending} onClick={saveMarkdown}>{markdown.isPending ? "Saving…" : "Save markdown"}</Button></>}>
        <Field label="Percent off" htmlFor="md-pct" error={percentError}><Input id="md-pct" inputMode="numeric" className="font-mono" invalid={!!percentError} value={percent} onChange={(e) => setPercent(e.target.value)} /></Field>
      </Dialog>
      <Dialog open={writing} onClose={closeWrite} title={`Write off ${picked.size} expired batches`} description="All units of each selected batch leave stock." footer={<><Button variant="secondary" onClick={closeWrite}>Cancel</Button><Button variant="danger" disabled={writeOff.isPending} onClick={doWriteOff}>{writeOff.isPending ? "Writing off…" : "Write off stock"}</Button></>}>
        <div className="flex flex-col gap-4">
          {error && <Alert tone="critical" title="Not written off">{error}</Alert>}
          <Field label="Reason" htmlFor="wo-reason" required><Input id="wo-reason" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          {needsWitness && (
            <Field label="Witness" htmlFor="wo-witness" required hint="A scheduled drug is destroyed in front of a second staff member.">
              <Combobox id="wo-witness" value={witnessId} onChange={setWitnessId} onSearchChange={setWitnessSearch} loading={witnesses.isPending} error={witnesses.error?.message} options={(witnesses.data ?? []).map((w) => ({ value: w.id, label: w.fullName }))} placeholder="Type a staff name" />
            </Field>
          )}
        </div>
      </Dialog>
    </>
  );
}

// The near-expiry window in days: one default and one per medicine category.
function RulesCard({ canManage }: { canManage: boolean }) {
  const rules = useNearExpiryRules();
  const save = useSaveRules();
  const [draft, setDraft] = useState<{ category: string; days: string }[] | null>(null);
  if (!rules.data) return null;
  const current = draft ?? [{ category: "", days: String(rules.data.defaultDays) }, ...rules.data.rules.filter((r) => r.category !== "").map((r) => ({ category: r.category, days: String(r.days) }))];
  const update = (i: number, patch: Partial<{ category: string; days: string }>) => setDraft(current.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <section className="mt-6 flex flex-col gap-3 rounded-md border border-border bg-surface p-4" aria-label="Near-expiry windows">
      <h2 className="text-section-title">Near-expiry windows</h2>
      <p className="text-label text-ink-muted">Days before expiry that stock counts as near expiry. The first row is the default; add a row for a medicine category that needs a different window.</p>
      {current.map((r, i) => (
        <div key={i} className="grid items-end gap-3 sm:grid-cols-[2fr_1fr]">
          <Field label={i === 0 ? "Default (all categories)" : "Medicine category"} htmlFor={`rule-cat-${i}`}>
            <Input id={`rule-cat-${i}`} disabled={i === 0 || !canManage} value={i === 0 ? "All other categories" : r.category} onChange={(e) => update(i, { category: e.target.value })} />
          </Field>
          <Field label="Days" htmlFor={`rule-days-${i}`}><Input id={`rule-days-${i}`} inputMode="numeric" className="font-mono" disabled={!canManage} value={r.days} onChange={(e) => update(i, { days: e.target.value })} /></Field>
        </div>
      ))}
      {canManage && (
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setDraft([...current, { category: "", days: "30" }])}>Add category</Button>
          <Button disabled={save.isPending || draft === null} onClick={() => save.mutate(current.map((r) => ({ category: r.category.trim(), days: Number(r.days) })), { onSuccess: () => (toast("Windows saved"), setDraft(null)), onError: (e) => toast(e.message) })}>Save windows</Button>
        </div>
      )}
    </section>
  );
}
