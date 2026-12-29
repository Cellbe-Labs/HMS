"use client";

import { Download, Printer } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { PatientPicker, type PickedPatient } from "@/features/patients";
import { Alert } from "@/shared/components/alert";
import { Button, buttonClass } from "@/shared/components/button";
import { DataTable, type Column } from "@/shared/components/data-table";
import { DatePicker } from "@/shared/components/date-picker";
import { Field, Select } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { SearchInput } from "@/shared/components/search-input";
import { useDebouncedValue } from "@/shared/hooks/use-debounced-value";
import { useSessionInfo } from "@/shared/lib/session-context";
import { pharmacyApi } from "../api/pharmacy-api";
import { usePharmacyReport } from "../hooks/use-pharmacy";
import type { PharmacyReportFilter, PharmacyReportRow } from "../types";
import { formatReportCell, isNumericKind, reportByKey, reportHref, type ReportDefinition } from "./report-config";

const SCHEDULES = [{ value: "", label: "All scheduled" }, { value: "H", label: "Schedule H" }, { value: "H1", label: "Schedule H1" }, { value: "X", label: "Schedule X" }, { value: "NDPS", label: "NDPS" }];
const DAY_OPTIONS = ["30", "60", "90", "180", "365"].map((d) => ({ value: d, label: `${d} days` }));

// One report as a table: the filters it takes, totals over the whole report, a print view and a
// CSV export that carry the same filters.
export function ReportPage({ reportKey, initial }: { reportKey: string; initial: PharmacyReportFilter }) {
  const def = reportByKey(reportKey);
  if (!def) return <Alert tone="critical" title="Unknown report">This report does not exist.</Alert>;
  return <ReportScreen def={def} initial={{ ...def.defaults, ...initial }} />;
}

function ReportScreen({ def, initial }: { def: ReportDefinition; initial: PharmacyReportFilter }) {
  const { hospital } = useSessionInfo();
  const [filter, setFilter] = useState<PharmacyReportFilter>(initial);
  const [patientName, setPatientName] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [exportError, setExportError] = useState(false);
  const term = useDebouncedValue((filter.search ?? "").trim());
  const needsPatient = def.filters.includes("patient") && !filter.patientId;
  const query = { ...filter, search: term || undefined };
  const report = usePharmacyReport(def.key, { ...query, page, pageSize: 50 }, !needsPatient);
  const change = (patch: PharmacyReportFilter) => {
    setFilter((f) => ({ ...f, ...patch }));
    setPage(1);
  };
  const has = (k: ReportDefinition["filters"][number]) => def.filters.includes(k);

  const columns: Column<PharmacyReportRow>[] = (report.data?.columns ?? []).map((c) => ({
    key: c.key,
    header: c.label,
    numeric: isNumericKind(c.kind),
    cell: (r) => formatReportCell(r[c.key], c.kind, hospital.currency),
  }));

  return (
    <>
      <PageHeader
        title={def.title}
        description={def.description}
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              disabled={needsPatient}
              onClick={() => {
                setExportError(false);
                pharmacyApi.downloadReport(def.key, query).catch(() => setExportError(true));
              }}
            >
              <Download size={16} aria-hidden /> Export CSV
            </Button>
            {needsPatient ? (
              <Button variant="secondary" disabled>
                <Printer size={16} aria-hidden /> Open print view
              </Button>
            ) : (
              <Link href={reportHref(def.key, query, true)} className={buttonClass("secondary")}>
                <Printer size={16} aria-hidden /> Open print view
              </Link>
            )}
          </div>
        }
      />
      {exportError && <Alert tone="critical" title="The file could not be made">Try again.</Alert>}
      <div className="mb-4 flex flex-wrap items-end gap-3">
        {has("dates") && (
          <>
            <Field label="From" htmlFor="rep-from">
              <DatePicker id="rep-from" value={filter.from ?? ""} onChange={(e) => change({ from: e.target.value || undefined })} />
            </Field>
            <Field label="To" htmlFor="rep-to">
              <DatePicker id="rep-to" value={filter.to ?? ""} onChange={(e) => change({ to: e.target.value || undefined })} />
            </Field>
          </>
        )}
        {has("by") && def.byOptions && (
          <Field label="Group" htmlFor="rep-by">
            <Select id="rep-by" value={filter.by ?? def.byOptions[0]!.value} onChange={(e) => change({ by: e.target.value })}>
              {def.byOptions.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </Select>
          </Field>
        )}
        {has("mode") && def.modeOptions && (
          <Field label="Show" htmlFor="rep-mode">
            <Select id="rep-mode" value={filter.mode ?? def.modeOptions[0]!.value} onChange={(e) => change({ mode: e.target.value })}>
              {def.modeOptions.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </Select>
          </Field>
        )}
        {has("days") && (
          <Field label={def.key === "expiry-list" ? "Expiring within" : "Look back"} htmlFor="rep-days">
            <Select id="rep-days" value={filter.days ?? "90"} onChange={(e) => change({ days: e.target.value })}>
              {DAY_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </Select>
          </Field>
        )}
        {has("schedule") && (
          <Field label="Schedule" htmlFor="rep-schedule">
            <Select id="rep-schedule" value={filter.schedule ?? ""} onChange={(e) => change({ schedule: e.target.value || undefined })}>
              {SCHEDULES.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </Select>
          </Field>
        )}
        {has("search") && <SearchInput value={filter.search ?? ""} onChange={(v) => change({ search: v })} placeholder="Search" label="Search the report" />}
      </div>

      {has("patient") && (
        filter.patientId ? (
          <div className="mb-4 flex items-center gap-3 text-ink">
            <span>Patient: <strong>{patientName ?? "selected"}</strong></span>
            <Button variant="secondary" size="sm" onClick={() => { setPatientName(null); change({ patientId: undefined }); }}>Change patient</Button>
          </div>
        ) : (
          <PatientPicker title="Choose the patient for the statement" onPick={(p: PickedPatient) => { setPatientName(`${p.fullName} (${p.mrn})`); change({ patientId: p.id }); }} />
        )
      )}

      {!needsPatient && (
        <>
          {report.data && report.data.notes.length > 0 && (
            <ul className="mb-3 text-caption text-ink-muted">
              {report.data.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          )}
          <DataTable
            caption={def.title}
            columns={columns}
            rows={report.data?.data}
            rowKey={(r) => JSON.stringify(r)}
            loading={report.isPending}
            busy={report.isPlaceholderData}
            error={report.error?.message}
            onRetry={() => void report.refetch()}
            pagination={report.data && { ...report.data.meta, onPageChange: setPage }}
            emptyMessage="Nothing to show for these filters."
          />
          {report.data?.totals && (
            <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 rounded-md border border-border bg-surface p-3">
              {report.data.columns
                .filter((c) => isNumericKind(c.kind) && report.data!.totals![c.key] != null)
                .map((c) => (
                  <div key={c.key} className="flex gap-2">
                    <dt className="text-ink-muted">Total {c.label.toLowerCase()}</dt>
                    <dd className="font-mono">{formatReportCell(report.data!.totals![c.key], c.kind, hospital.currency)}</dd>
                  </div>
                ))}
            </dl>
          )}
        </>
      )}
    </>
  );
}
