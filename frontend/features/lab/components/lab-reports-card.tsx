"use client";

import { FileText } from "lucide-react";
import { useState } from "react";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { FileDrop } from "@/shared/components/file-drop";
import { formatDateTime } from "@/shared/lib/format";
import { ensureSession } from "@/shared/lib/api-client";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { labApi } from "../api/lab-api";
import { useLabOrderReports, useUploadLabOrderReport } from "../hooks/use-lab";

const TYPES = ["application/pdf", "image/jpeg", "image/png"];
const size = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

// Machine printouts kept with the order. Hidden when the list cannot load, so a missing
// table never breaks the page around it.
export function LabReportsCard({ orderId, canUpload }: { orderId: string; canUpload: boolean }) {
  const { hospital } = useSessionInfo();
  const list = useLabOrderReports(orderId);
  const upload = useUploadLabOrderReport(orderId);
  const [file, setFile] = useState<File | null>(null);
  if (list.isError) return null;
  const reports = list.data ?? [];

  const open = async (id: string) => {
    const tab = window.open("about:blank", "_blank");
    await ensureSession().catch(() => undefined);
    if (tab) tab.location.href = labApi.orderReportUrl(orderId, id);
  };

  return (
    <section className="space-y-3 rounded-lg border border-border bg-surface p-5" aria-label="Lab machine reports">
      <h2 className="text-h3 font-semibold text-ink">Machine reports</h2>
      {list.isPending ? (
        <p className="text-label text-ink-muted">Checking for saved reports.</p>
      ) : reports.length === 0 ? (
        <p className="text-label text-ink-muted">No report is saved with this order yet.</p>
      ) : (
        <ul className="divide-y divide-border">
          {reports.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <button type="button" onClick={() => open(r.id)} className="inline-flex items-center gap-1 font-semibold text-primary hover:underline">
                <FileText size={16} aria-hidden />
                {r.fileName}
                <span className="font-normal text-ink-muted">({size(r.sizeBytes)})</span>
              </button>
              <span className="text-caption text-ink-muted">
                {formatDateTime(r.uploadedAt, hospital.timezone)} by {r.uploadedBy?.name ?? "staff"}
              </span>
            </li>
          ))}
        </ul>
      )}
      {canUpload && (
        <div className="space-y-2">
          <FileDrop id="lab-machine-report" file={file} onPick={setFile} accept={TYPES} title="Save a machine report" hint="A PDF, JPEG or PNG printout. It does not change the results." disabled={upload.isPending} />
          {upload.error && <Alert tone="critical" title="Could not save the report">{upload.error.message}</Alert>}
          {file && (
            <Button
              disabled={upload.isPending}
              onClick={() => upload.mutate(file, { onSuccess: () => { toast("Report saved"); setFile(null); } })}
            >
              Save report
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
