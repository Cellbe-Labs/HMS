"use client";

import { useState } from "react";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { Dialog } from "@/shared/components/dialog";
import { Checkbox, Field, Input, Select } from "@/shared/components/field";
import { ApiError } from "@/shared/lib/api-client";
import { toast } from "@/shared/lib/toast";
import { useLabTest, useUpdateLabTest } from "../hooks/use-lab";
import { LAB_SAMPLE_TYPE_LABELS, LAB_SAMPLE_TYPES, type LabSampleType } from "../types";

export function EditLabTestDialog({ testId, onClose }: { testId: string; onClose: () => void }) {
  const testQuery = useLabTest(testId);
  const update = useUpdateLabTest();
  const detail = testQuery.data;

  const [sampleType, setSampleType] = useState<LabSampleType | null>(null);
  const [tatText, setTatText] = useState<string | null>(null);
  const [isActive, setIsActive] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  const effectiveSample = sampleType ?? detail?.sampleType ?? "BLOOD";
  const effectiveTat =
    tatText ?? (detail?.turnaroundHours != null ? String(detail.turnaroundHours) : "");
  const effectiveActive = isActive ?? detail?.isActive ?? true;

  const tatTrim = effectiveTat.trim();
  const tatError =
    tatTrim !== "" && !/^\d{1,3}$/.test(tatTrim)
      ? "Enter whole hours, e.g. 4"
      : tatTrim !== "" && Number(tatTrim) < 1
        ? "At least 1 hour"
        : null;

  const handleSave = () => {
    if (!detail || tatError) return;
    setError(null);
    update.mutate(
      {
        id: detail.id,
        body: {
          sampleType: effectiveSample,
          turnaroundHours: tatTrim ? Number(tatTrim) : null,
          isActive: effectiveActive,
          version: detail.version,
        },
      },
      {
        onSuccess: () => {
          toast(`Updated ${detail.name}`);
          onClose();
        },
        onError: (e) =>
          setError(
            e instanceof ApiError || e instanceof Error ? e.message : "Could not update lab test",
          ),
      },
    );
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={detail ? `Edit ${detail.name}` : "Edit lab test"}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" type="button" onClick={onClose} disabled={update.isPending}>
            Cancel
          </Button>
          <Button
            variant="primary"
            type="button"
            onClick={handleSave}
            disabled={!detail || !!tatError || update.isPending}
          >
            {update.isPending ? "Saving…" : "Save changes"}
          </Button>
        </div>
      }
    >
      {testQuery.isPending ? (
        <p className="py-4 text-body text-ink-muted">Loading test details…</p>
      ) : testQuery.isError ? (
        <Alert tone="critical" title="Could not load test">
          {testQuery.error.message}
        </Alert>
      ) : detail ? (
        <div className="space-y-4 py-2">
          {error && (
            <Alert tone="critical" title="Not updated">
              {error}
            </Alert>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Sample" htmlFor="edit-specimen-select" required>
              <Select
                id="edit-specimen-select"
                value={effectiveSample}
                onChange={(e) => setSampleType(e.target.value as LabSampleType)}
              >
                {LAB_SAMPLE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {LAB_SAMPLE_TYPE_LABELS[t]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Turnaround in hours (optional)"
              htmlFor="edit-tat-input"
              error={tatError ?? undefined}
            >
              <Input
                id="edit-tat-input"
                inputMode="numeric"
                className="font-mono"
                invalid={!!tatError}
                value={effectiveTat}
                onChange={(e) => setTatText(e.target.value)}
              />
            </Field>
          </div>
          <Checkbox
            id="edit-lab-active"
            label="Active (available for ordering)"
            checked={effectiveActive}
            onChange={(e) => setIsActive(e.target.checked)}
          />
          {detail.parameters.length > 0 && (
            <p className="text-caption text-ink-muted">
              Parameters configured: {detail.parameters.map((p) => p.name).join(", ")}
            </p>
          )}
        </div>
      ) : null}
    </Dialog>
  );
}
