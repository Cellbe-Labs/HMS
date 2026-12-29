"use client";

import { useHospital } from "@/features/settings";
import { Alert } from "@/shared/components/alert";
import { PrintLayout } from "@/shared/components/print-layout";
import { PageSkeleton } from "@/shared/components/skeleton";
import { formatDate } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { usePharmacyReport } from "../hooks/use-pharmacy";
import type { PharmacyReportFilter, PharmacyReportKey } from "../types";
import { formatReportCell, isNumericKind, reportByKey, reportHref } from "./report-config";

const cell = "border border-black/40 px-1.5 py-1";
const PRINT_ROWS = 5000;

// Any pharmacy report on paper, under the hospital's header: up to 5000 rows of one filter.
export function ReportPrintPage({ reportKey, filter }: { reportKey: string; filter: PharmacyReportFilter }) {
  const def = reportByKey(reportKey);
  const { hospital: session } = useSessionInfo();
  const hospital = useHospital();
  const report = usePharmacyReport((def?.key ?? "price-list") as PharmacyReportKey, { ...filter, page: 1, pageSize: PRINT_ROWS }, Boolean(def));

  if (!def) return <Alert tone="critical" title="Unknown report">This report does not exist.</Alert>;
  if (report.isPending || hospital.isPending) return <PageSkeleton />;
  if (report.isError || hospital.isError) {
    return (
      <Alert tone="critical" title="The report could not load">
        {report.error?.message ?? hospital.error?.message}
      </Alert>
    );
  }
  const data = report.data;
  const period = def.filters.includes("dates") ? `${formatDate(data.from, "UTC")} to ${formatDate(data.to, "UTC")}` : undefined;
  const totals = data.totals;

  return (
    <PrintLayout hospital={hospital.data} title={data.title} subtitle={period} backHref={reportHref(def.key, filter)} backLabel="Back to the report">
      {data.meta.total > data.data.length && (
        <p className="text-[9pt] print:hidden">
          Showing the first {data.data.length} of {data.meta.total} rows. Narrow the filters to print the rest.
        </p>
      )}
      <table className="w-full border-collapse text-[8.5pt]" aria-label={data.title}>
        <thead>
          <tr className="text-left">
            {data.columns.map((c) => (
              <th key={c.key} className={`${cell} ${isNumericKind(c.kind) ? "text-right" : ""}`}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.data.map((r, i) => (
            <tr key={i}>
              {data.columns.map((c) => (
                <td key={c.key} className={`${cell} ${isNumericKind(c.kind) ? "text-right font-mono" : ""}`}>
                  {formatReportCell(r[c.key], c.kind, session.currency)}
                </td>
              ))}
            </tr>
          ))}
          {totals && (
            <tr className="font-semibold">
              {data.columns.map((c) => (
                <td key={c.key} className={`${cell} ${isNumericKind(c.kind) ? "text-right font-mono" : ""}`}>
                  {totals[c.key] == null ? "" : formatReportCell(totals[c.key], c.kind, session.currency)}
                </td>
              ))}
            </tr>
          )}
        </tbody>
      </table>
      {data.notes.map((n) => (
        <p key={n} className="mt-2 text-[8.5pt]">
          {n}
        </p>
      ))}
      <p className="mt-6 text-[8.5pt]">Pharmacist signature: ______________________</p>
    </PrintLayout>
  );
}
