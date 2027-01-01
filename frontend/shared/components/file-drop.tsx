"use client";

import { FileText, Upload } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "./button";

interface FileDropProps {
  id: string;
  file: File | null;
  onPick: (file: File | null) => void;
  // Allowed types: MIME types ("image/png") and/or extensions (".csv").
  accept: string[];
  maxMb?: number;
  title?: string;
  hint?: string;
  // A file that was already chosen is shown as a row; without it the box only takes a new file.
  disabled?: boolean;
}

const fits = (file: File, accept: string[]) => accept.some((a) => (a.startsWith(".") ? file.name.toLowerCase().endsWith(a.toLowerCase()) : file.type === a));

// The one file chooser: a dashed box to click or drop on, then the chosen file with a preview,
// Replace and Remove. Wrong types and oversize files are turned away with a message.
export function FileDrop({ id, file, onPick, accept, maxMb = 10, title = "Upload a file", hint = "Click to choose a file, or drop it here", disabled = false }: FileDropProps) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const isImage = file?.type.startsWith("image/") ?? false;
  const previewUrl = useMemo(() => (file && isImage ? URL.createObjectURL(file) : null), [file, isImage]);
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  const take = (picked: File | undefined) => {
    if (!picked) return;
    if (!fits(picked, accept)) return setProblem(`Choose a ${[...new Set(accept.map((a) => a.replace(/^.*\//, "").replace(/^\./, "").toUpperCase()))].join(", ")} file.`);
    if (picked.size > maxMb * 1024 * 1024) return setProblem(`Choose a file under ${maxMb} MB.`);
    setProblem(null);
    onPick(picked);
  };

  return (
    <div className="flex flex-col gap-1">
      <input ref={input} id={id} type="file" accept={accept.join(",")} disabled={disabled} className="sr-only" onChange={(e) => { take(e.target.files?.[0]); e.target.value = ""; }} />
      {file ? (
        <div className="flex items-center gap-3 rounded-md border border-border bg-surface p-3">
          {previewUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- a local preview of the chosen file
            <img src={previewUrl} alt="Preview of the chosen file" className="h-16 w-14 rounded-sm border border-border object-cover" />
          ) : (
            <span className="flex h-16 w-14 items-center justify-center rounded-sm border border-border bg-surface-sunken text-ink-muted">
              <FileText aria-hidden className="h-6 w-6" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium text-ink">{file.name}</p>
            <p className="text-caption text-ink-muted">{file.size < 1024 * 1024 ? `${Math.max(1, Math.round(file.size / 1024))} KB` : `${(file.size / 1024 / 1024).toFixed(1)} MB`}</p>
          </div>
          <Button type="button" size="sm" variant="secondary" disabled={disabled} onClick={() => input.current?.click()}>
            Replace
          </Button>
          <Button type="button" size="sm" variant="ghost" disabled={disabled} onClick={() => { setProblem(null); onPick(null); }}>
            Remove
          </Button>
        </div>
      ) : (
        <button
          type="button"
          disabled={disabled}
          onClick={() => input.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); if (!disabled) take(e.dataTransfer.files?.[0]); }}
          className={`flex w-full flex-col items-center gap-1 rounded-md border-2 border-dashed px-4 py-6 text-center ${over ? "border-primary bg-surface-sunken" : "border-border-strong bg-surface"}`}
        >
          <Upload aria-hidden className="h-6 w-6 text-ink-muted" />
          <span className="font-medium text-ink">{title}</span>
          <span className="text-caption text-ink-muted">{hint}</span>
        </button>
      )}
      {problem && <p className="text-label font-medium text-critical">{problem}</p>}
    </div>
  );
}
