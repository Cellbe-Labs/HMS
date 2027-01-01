"use client";

import { Download } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Alert } from "@/shared/components/alert";
import { Button, buttonClass } from "@/shared/components/button";
import { DataTable, type Column } from "@/shared/components/data-table";
import { FileDrop } from "@/shared/components/file-drop";
import { PageHeader } from "@/shared/components/page-header";
import { StatusPill } from "@/shared/components/status-pill";
import { toast } from "@/shared/lib/toast";
import { pricingApi } from "../api/pricing-api";
import { useImportMedicines } from "../hooks/use-pricing";
import { checkImportText } from "../schemas/pricing-schemas";
import type { PharmacyMedicineImportResult, PharmacyMedicineImportRow } from "../types";

// Bulk-add medicines from a CSV file. The file is read here in the browser; the first run is a
// check only (dry run), and nothing is added until the check passes and the user confirms.
export function MedicineImportPage() {
  const run = useImportMedicines();
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [checked, setChecked] = useState<PharmacyMedicineImportResult | null>(null);
  const [done, setDone] = useState<PharmacyMedicineImportResult | null>(null);

  const reset = () => {
    setChecked(null);
    setDone(null);
    run.reset();
  };

  const onFile = async (picked: File | null) => {
    reset();
    setText(null);
    setFileError(null);
    setFile(picked ?? null);
    if (!picked) return;
    const content = await picked.text();
    const problem = checkImportText(content);
    if (problem) setFileError(problem);
    else setText(content);
  };

  const check = () => text && run.mutate({ csv: text, dryRun: true }, { onSuccess: (r) => (setDone(null), setChecked(r)) });
  const importNow = () =>
    text &&
    run.mutate(
      { csv: text, dryRun: false },
      {
        onSuccess: (r) => {
          setDone(r);
          setChecked(null);
          toast(`${r.created} ${r.created === 1 ? "medicine" : "medicines"} added`);
        },
      },
    );

  const result = done ?? checked;
  const columns: Column<PharmacyMedicineImportRow>[] = [
    { key: "row", header: "Line", numeric: true, cell: (r) => <span className="font-mono">{r.row}</span> },
    { key: "code", header: "Code", cell: (r) => <span className="font-mono">{r.code || "—"}</span> },
    { key: "name", header: "Medicine", cell: (r) => r.name || "—" },
    { key: "status", header: "Result", cell: (r) => <StatusPill tone={r.status === "OK" ? "success" : "critical"}>{r.status === "OK" ? (done ? "Added" : "Ready") : "Has errors"}</StatusPill> },
    { key: "errors", header: "What to fix", cell: (r) => (r.errors.length ? <ul className="list-disc pl-4">{r.errors.map((e) => <li key={e}>{e}</li>)}</ul> : "—") },
  ];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Import medicines"
        description="Add many medicines from a CSV file. Prices are in rupees. Each line is checked on its own."
        actions={
          <div className="flex gap-2">
            <a href={pricingApi.importTemplateUrl()} className={buttonClass("secondary")} download>
              <Download size={16} aria-hidden /> Download the template
            </a>
            <Link href="/pharmacy/medicines" className={buttonClass("secondary")}>
              Back to medicines
            </Link>
          </div>
        }
      />
      <div className="flex max-w-xl flex-col gap-2 rounded-md border border-border bg-surface p-4">
        <label htmlFor="import-file" className="text-label font-semibold">
          CSV file
        </label>
        <FileDrop id="import-file" file={file} onPick={(f) => void onFile(f)} accept={[".csv", "text/csv"]} title="Upload the medicine list" hint="Click to choose a CSV file, or drop it here" />
        {file && !fileError && text && <p className="text-caption text-ink-muted">{file.name} is ready to check.</p>}
        {fileError && (
          <Alert tone="critical" title="This file cannot be used">
            {fileError}
          </Alert>
        )}
        <div className="flex gap-2">
          <Button onClick={check} disabled={!text || run.isPending}>
            {run.isPending && run.variables?.dryRun ? "Checking…" : "Check the file"}
          </Button>
        </div>
      </div>

      {run.isError && (
        <Alert tone="critical" title="Not imported">
          {run.error.message}
        </Alert>
      )}

      {result && (
        <>
          <Alert tone={result.failed > 0 ? "warning" : "info"} title={done ? `${result.created} added, ${result.failed} not added` : `${result.valid} of ${result.total} lines are ready`}>
            {done
              ? "Fix the lines that were not added in the file and import it again; lines already added are skipped as duplicates."
              : result.failed > 0
                ? "Lines with errors are skipped. Fix them in the file and check again, or import the good lines now."
                : "Nothing has been added yet."}
          </Alert>
          <DataTable caption="Import result" columns={columns} rows={result.rows} rowKey={(r) => String(r.row)} emptyMessage="The file has no lines." />
          {checked && (
            <div className="flex gap-2">
              <Button onClick={importNow} disabled={run.isPending || checked.valid === 0}>
                {run.isPending && !run.variables?.dryRun ? "Importing…" : `Import ${checked.valid} ${checked.valid === 1 ? "medicine" : "medicines"}`}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
