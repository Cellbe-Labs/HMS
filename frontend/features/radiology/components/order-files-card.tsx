"use client";

import { FileImage } from "lucide-react";
import { useState } from "react";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { Card } from "@/shared/components/card";
import { FileDrop } from "@/shared/components/file-drop";
import { ensureSession } from "@/shared/lib/api-client";
import { formatDateTime } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { radiologyApi } from "../api/radiology-api";
import { useRadiologyFiles, useUploadRadiologyFile } from "../hooks/use-radiology";

const TYPES = ["application/pdf", "image/jpeg", "image/png"];
const size = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

// Images and films kept with the order (a scan exported as PDF, JPEG or PNG). Hidden when the list
// cannot load, so a missing table never breaks the page around it.
export function OrderFilesCard({ orderId, canUpload }: { orderId: string; canUpload: boolean }) {
  const { hospital } = useSessionInfo();
  const list = useRadiologyFiles(orderId);
  const upload = useUploadRadiologyFile(orderId);
  const [file, setFile] = useState<File | null>(null);
  if (list.isError) return null;
  const files = list.data ?? [];

  const open = async (id: string) => {
    const tab = window.open("about:blank", "_blank");
    await ensureSession().catch(() => undefined);
    if (tab) tab.location.href = radiologyApi.fileUrl(orderId, id);
  };

  return (
    <Card title="Images and films" description="Files kept with this order. They do not change the report.">
      {list.isPending ? (
        <p className="text-label text-ink-muted">Checking for saved files.</p>
      ) : files.length === 0 ? (
        <p className="text-label text-ink-muted">No image or film is saved with this order yet.</p>
      ) : (
        <ul className="divide-y divide-border">
          {files.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <button type="button" onClick={() => open(f.id)} className="inline-flex items-center gap-1 font-semibold text-primary hover:underline">
                <FileImage size={16} aria-hidden />
                {f.fileName}
                <span className="font-normal text-ink-muted">({size(f.sizeBytes)})</span>
              </button>
              <span className="text-caption text-ink-muted">
                {formatDateTime(f.uploadedAt, hospital.timezone)} by {f.uploadedBy?.name ?? "staff"}
              </span>
            </li>
          ))}
        </ul>
      )}
      {canUpload && (
        <div className="mt-3 space-y-2">
          <FileDrop id="imaging-file" file={file} onPick={setFile} accept={TYPES} title="Save an image or film" hint="A PDF, JPEG or PNG. It does not change the report." disabled={upload.isPending} />
          {upload.error && <Alert tone="critical" title="Could not save the file">{upload.error.message}</Alert>}
          {file && (
            <Button disabled={upload.isPending} onClick={() => upload.mutate(file, { onSuccess: () => { toast("File saved"); setFile(null); } })}>
              {upload.isPending ? "Saving…" : "Save file"}
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}
