"use client";

import { ChevronDown, ChevronRight } from "lucide-react";
import { useState } from "react";
import { useAiStatus, useLabResultsFromReport } from "@/features/ai";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { FileDrop } from "@/shared/components/file-drop";
import { SkeletonList } from "@/shared/components/skeleton";
import { StatusPill } from "@/shared/components/status-pill";
import { usePermission } from "@/shared/hooks/use-permission";
import { useLabTestsByIds } from "../hooks/use-lab";
import type { LabOrderDetail, LabTestDetail, LabTestParameter } from "../types";

export interface ResultInputState {
  orderItemId: string;
  parameterId: string;
  testName: string;
  parameterName: string;
  unit: string | null;
  referenceRange: string | null;
  // The test master's usual limits, for the flag shown while typing. The API judges the saved value.
  low: number | null;
  high: number | null;
  criticalLow: number | null;
  criticalHigh: number | null;
  value: string;
  notes: string;
}

// Low, High or Normal for what is typed, or null while it is empty or not a number.
export function liveFlag(row: Pick<ResultInputState, "value" | "low" | "high" | "criticalLow" | "criticalHigh">): { label: string; tone: "success" | "warning" | "critical" } | null {
  const text = row.value.trim();
  const n = Number(text);
  if (text === "" || !Number.isFinite(n)) return null;
  if (row.criticalLow != null && n <= row.criticalLow) return { label: "Critical low", tone: "critical" };
  if (row.criticalHigh != null && n >= row.criticalHigh) return { label: "Critical high", tone: "critical" };
  if (row.low != null && n < row.low) return { label: "Low", tone: "warning" };
  if (row.high != null && n > row.high) return { label: "High", tone: "warning" };
  if (row.low == null && row.high == null) return null;
  return { label: "Normal", tone: "success" };
}

// A value ten times outside the usual range is more likely a unit or typing slip than a patient:
// 180000 typed where the unit is lakh.
export function implausible(row: Pick<ResultInputState, "value" | "low" | "high">) {
  const text = row.value.trim();
  const n = Number(text);
  if (text === "" || !Number.isFinite(n)) return false;
  return (row.high != null && row.high > 0 && n > row.high * 10) || (row.low != null && row.low > 0 && n < row.low / 10);
}

type Props = {
  order: LabOrderDetail;
  onSubmit: (results: Array<{ orderItemId: string; parameterId: string; value: string; notes?: string | null }>) => void;
  isSubmitting?: boolean;
  onCancel: () => void;
  // Why the last save failed; shown beside the Save button, where the user is looking.
  error?: string;
};

// The usual range from the test master, shown as a guide while typing. The API works out the
// range for the patient's age and gender, and the flag, when the result is saved.
function defaultRange(p: LabTestParameter) {
  if (p.defaultNormalLow != null && p.defaultNormalHigh != null) return `${p.defaultNormalLow}–${p.defaultNormalHigh}`;
  if (p.defaultNormalLow != null) return `≥ ${p.defaultNormalLow}`;
  if (p.defaultNormalHigh != null) return `≤ ${p.defaultNormalHigh}`;
  return null;
}

// A result can be saved only for a test whose sample is in (and, sent outside, whose report is back).
export const readyForResults = (item: LabOrderDetail["items"][number]) =>
  (item.status === "COLLECTED" || item.status === "RESULT_ENTERED") && !(item.outsource && !item.outsource.receivedAt);

// One row per parameter of each test on the order (from the test master), filled with any
// result already entered. A result is always for a parameter, never for the test as a whole.
export function rowsFor(order: LabOrderDetail, tests: LabTestDetail[]): ResultInputState[] {
  const byId = new Map(tests.map((t) => [t.id, t]));
  return order.items.filter(readyForResults).flatMap((item) => {
    const entered = new Map((item.results ?? []).map((r) => [r.parameterId, r]));
    const parameters = [...(byId.get(item.testId)?.parameters ?? [])].sort((a, b) => a.position - b.position);
    return parameters.map((p) => {
      const res = entered.get(p.id);
      return {
        orderItemId: item.id,
        parameterId: p.id,
        testName: item.testName,
        parameterName: p.name,
        unit: res?.unit ?? p.unit ?? null,
        referenceRange: res?.referenceRange ?? defaultRange(p),
        low: p.defaultNormalLow ?? null,
        high: p.defaultNormalHigh ?? null,
        criticalLow: p.defaultCriticalLow ?? null,
        criticalHigh: p.defaultCriticalHigh ?? null,
        value: res?.value ?? "",
        notes: res?.notes ?? "",
      };
    });
  });
}

export function ResultsEntryForm(props: Props) {
  const testIds = [...new Set(props.order.items.map((i) => i.testId))];
  const tests = useLabTestsByIds(testIds);
  if (tests.error) {
    return (
      <Alert tone="critical" title="Tests could not load">
        {tests.error.message}
      </Alert>
    );
  }
  if (!tests.data) return <SkeletonList rows={3} label="Loading the tests…" />;
  return <ResultsEntryRows {...props} initialRows={rowsFor(props.order, tests.data)} />;
}

const REPORT_TYPES = ["application/pdf", "image/jpeg", "image/png"];
const rowKey = (r: { orderItemId: string; parameterId: string }) => `${r.orderItemId}:${r.parameterId}`;

// Upload the lab's printed or PDF report and the boxes fill themselves. Only empty boxes are filled, and
// every value stays editable: the technician checks them before saving.
function ReportReader({ orderId, onRead }: { orderId: string; onRead: (found: { orderItemId: string; parameterId: string; value: string }[], asked: number) => void }) {
  const canUse = usePermission("ai.use");
  const canSeeUsage = usePermission("ai.usage.read");
  const status = useAiStatus();
  const read = useLabResultsFromReport();
  const [file, setFile] = useState<File | null>(null);
  if (!canUse || status.isPending) return null;
  if (!status.data?.enabled) {
    // Only someone who can switch it on is told; for everyone else it is just not there.
    return canSeeUsage ? <p className="text-caption text-ink-muted">Uploading a report to fill these boxes needs the AI helpers, which are off.</p> : null;
  }
  const start = (picked: File | null) => {
    setFile(picked);
    read.reset();
    if (!picked) return;
    read.mutate({ labOrderId: orderId, file: picked }, { onSuccess: (res) => onRead(res.draft.results, res.draft.asked) });
  };
  return (
    <div className="flex flex-col gap-2 rounded-md border border-border bg-surface p-3">
      <p className="text-label font-medium text-ink">Fill from a report</p>
      <FileDrop id="report-read" file={file} onPick={start} accept={REPORT_TYPES} title="Upload the lab report" hint="A PDF or photo from the analyser or outside lab. The results are filled in below for you to check." disabled={read.isPending} />
      {read.isPending && <p className="text-label text-ink-muted">Reading the report…</p>}
      {read.isError && (
        <Alert tone="critical" title="The report could not be read">
          {read.error.message} You can still type the results below.
        </Alert>
      )}
    </div>
  );
}

function ResultsEntryRows({ onSubmit, isSubmitting = false, onCancel, error, initialRows, order }: Props & { initialRows: ResultInputState[] }) {
  const [rows, setRows] = useState<ResultInputState[]>(initialRows);
  // Boxes filled from a report: marked until the technician changes them.
  const [fromReport, setFromReport] = useState<Set<string>>(new Set());
  const [readNote, setReadNote] = useState<string | null>(null);
  // Tests opened, and rows whose note box is open (a saved note always shows). Tests start closed so a
  // long order reads as a list of what is on it; a lone test starts open.
  const [opened, setOpened] = useState<Set<string>>(() => {
    const ids = new Set(initialRows.map((r) => r.orderItemId));
    return ids.size === 1 ? ids : new Set<string>();
  });
  const [noteOpen, setNoteOpen] = useState<Set<string>>(new Set());
  const toggle = (set: Set<string>, key: string) => {
    const next = new Set(set);
    if (!next.delete(key)) next.add(key);
    return next;
  };

  const fillFromReport = (found: { orderItemId: string; parameterId: string; value: string }[], asked: number) => {
    const byKey = new Map(found.map((f) => [rowKey(f), f.value]));
    const filled = new Set<string>();
    setRows((prev) =>
      prev.map((r) => {
        const value = byKey.get(rowKey(r));
        if (!value || r.value.trim()) return r;
        filled.add(rowKey(r));
        return { ...r, value };
      }),
    );
    setFromReport(filled);
    // What was filled must be seen to be checked.
    setOpened((prev) => new Set([...prev, ...[...filled].map((k) => k.split(":")[0]!)]));
    setReadNote(filled.size === 0 ? "No result on that report matched a test on this order." : `Filled ${filled.size} of ${asked} results from the report. Check each one before saving.`);
  };

  const handleChange = (index: number, field: "value" | "notes", text: string) => {
    setWarned(false);
    setRows((prev) => {
      const next = [...prev];
      next[index] = { ...next[index]!, [field]: text };
      return next;
    });
    if (field === "value") setFromReport((prev) => (prev.has(rowKey(rows[index]!)) ? new Set([...prev].filter((k) => k !== rowKey(rows[index]!))) : prev));
  };

  // One card per test on the order, each row keeping its place in the flat list the form edits.
  const groups = rows.reduce<{ orderItemId: string; testName: string; rows: { row: ResultInputState; idx: number }[] }[]>((acc, row, idx) => {
    const last = acc.find((g) => g.orderItemId === row.orderItemId);
    if (last) last.rows.push({ row, idx });
    else acc.push({ orderItemId: row.orderItemId, testName: row.testName, rows: [{ row, idx }] });
    return acc;
  }, []);

  const filledCount = rows.filter((r) => r.value.trim()).length;
  const changed = rows.some((r) => {
    const was = initialRows.find((i) => rowKey(i) === rowKey(r));
    return r.value.trim() && (!was || was.value.trim() !== r.value.trim() || was.notes.trim() !== r.notes.trim());
  });

  // The odd values the technician has already confirmed by pressing Save a second time.
  const [confirmed, setConfirmed] = useState("");
  const odd = rows.filter(implausible);
  const oddKey = odd.map((r) => `${rowKey(r)}=${r.value.trim()}`).join("|");
  const askAgain = oddKey !== "" && oddKey !== confirmed;
  const [warned, setWarned] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (askAgain && !warned) return setWarned(true);
    setConfirmed(oddKey);
    // Only what was filled in or changed is sent: results not yet known can be added later.
    const before = new Map(initialRows.map((r) => [rowKey(r), r]));
    const valid = rows.filter((r) => {
      if (r.value.trim().length === 0) return false;
      const was = before.get(rowKey(r));
      return !was || was.value.trim() !== r.value.trim() || was.notes.trim() !== r.notes.trim();
    });
    if (valid.length === 0) return;

    onSubmit(
      valid.map((r) => ({
        orderItemId: r.orderItemId,
        parameterId: r.parameterId,
        value: r.value.trim(),
        notes: r.notes.trim() || null,
      })),
    );
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4 pb-2">
      <ReportReader orderId={order.id} onRead={fillFromReport} />
      {order.items.filter((i) => i.status !== "CANCELLED" && !readyForResults(i)).map((i) => (
        <Alert key={i.id} tone="info" title={i.testName}>
          {i.outsource && !i.outsource.receivedAt ? `With ${i.outsource.labName}. Record that the report was received first.` : "Collect its sample first, from the order."}
        </Alert>
      ))}
      {readNote && (
        <Alert tone={fromReport.size > 0 ? "info" : "warning"} title={fromReport.size > 0 ? "Report read" : "Nothing filled"}>
          {readNote}
        </Alert>
      )}
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
      {groups.map((g) => {
        const isFolded = !opened.has(g.orderItemId);
        const done = g.rows.filter((r) => r.row.value.trim()).length;
        return (
          <section key={g.orderItemId} aria-label={g.testName} className="overflow-hidden rounded-md border border-border bg-surface">
            <button
              type="button"
              aria-expanded={!isFolded}
              onClick={() => setOpened((prev) => toggle(prev, g.orderItemId))}
              className="flex w-full items-center gap-2 border-b border-border bg-surface-sunken px-4 py-2 text-left"
            >
              {isFolded ? <ChevronRight size={18} aria-hidden className="text-ink-muted" /> : <ChevronDown size={18} aria-hidden className="text-ink-muted" />}
              <h3 className="flex-1 font-semibold text-ink">{g.testName}</h3>
              <span className="text-caption text-ink-muted">
                {done} of {g.rows.length} entered
              </span>
            </button>
            {!isFolded && (
              <ul className="divide-y divide-border">
                {g.rows.map(({ row, idx }) => {
                  const key = rowKey(row);
                  const flag = liveFlag(row);
                  const showNote = row.notes.trim() !== "" || noteOpen.has(key);
                  return (
                    <li key={`${key}-${idx}`} className="grid items-start gap-x-4 gap-y-1 px-4 py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,1fr)]">
                      <div>
                        <p className="font-medium text-ink">{row.parameterName}</p>
                        <p className="font-mono text-caption text-ink-muted">{row.referenceRange ? `Normal ${row.referenceRange}` : "No range set"}</p>
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            inputMode="decimal"
                            data-result
                            aria-label={`${row.parameterName} value`}
                            value={row.value}
                            onChange={(e) => handleChange(idx, "value", e.target.value)}
                            onKeyDown={(e) => {
                              // Enter goes to the next result box instead of submitting.
                              if (e.key !== "Enter") return;
                              e.preventDefault();
                              const boxes = Array.from(e.currentTarget.form?.querySelectorAll<HTMLInputElement>("input[data-result]") ?? []);
                              boxes[boxes.indexOf(e.currentTarget) + 1]?.focus();
                            }}
                            placeholder="Result"
                            className={`h-10 w-36 rounded-sm bg-surface px-3 font-mono text-body text-ink focus:outline-none ${
                              flag?.tone === "critical" ? "border-2 border-critical" : flag?.tone === "warning" ? "border-2 border-warning" : "border border-border-strong focus:border-primary"
                            }`}
                          />
                          {row.unit && <span className="whitespace-nowrap font-mono text-caption text-ink-muted">{row.unit}</span>}
                          {flag && <StatusPill tone={flag.tone}>{flag.label}</StatusPill>}
                        </div>
                        {fromReport.has(key) && <span className="mt-1 block text-caption font-medium text-primary">From the report: check it</span>}
                      </div>
                      {showNote ? (
                        <input
                          type="text"
                          aria-label={`${row.parameterName} notes`}
                          value={row.notes}
                          onChange={(e) => handleChange(idx, "notes", e.target.value)}
                          placeholder="Note"
                          className="h-10 w-full rounded-sm border border-border bg-surface px-3 text-body text-ink focus:border-primary focus:outline-none"
                        />
                      ) : (
                        <button type="button" onClick={() => setNoteOpen((prev) => toggle(prev, key))} className="h-10 text-left text-label font-medium text-primary underline-offset-2 hover:underline" aria-label={`Add a note to ${row.parameterName}`}>
                          Add note
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
      </div>

      <div className="sticky bottom-0 -mx-1 flex flex-wrap items-center justify-end gap-3 border-t border-border bg-surface px-1 py-3">
        {error && (
          <div className="w-full">
            <Alert tone="critical" title="Could not save the results">
              {error}
            </Alert>
          </div>
        )}
        {warned && askAgain && (
          <div className="w-full">
            <Alert tone="warning" title="Check these values">
              {odd.map((r) => `${r.parameterName}: ${r.value.trim()} ${r.unit ?? ""}`.trim()).join("; ")}. Far outside the usual range. Check the unit, then save again.
            </Alert>
          </div>
        )}
        <span className="mr-auto text-label text-ink-muted">{filledCount} of {rows.length} results entered</span>
        <Button variant="ghost" type="button" onClick={onCancel} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button variant="primary" type="submit" disabled={isSubmitting || !changed}>
          {isSubmitting ? "Saving…" : warned && askAgain ? "Save anyway" : "Save results"}
        </Button>
      </div>
    </form>
  );
}

