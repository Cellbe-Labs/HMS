"use client";

import { useState } from "react";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { Combobox } from "@/shared/components/combobox";
import { Dialog } from "@/shared/components/dialog";
import { Field, Input, Select, Textarea } from "@/shared/components/field";
import { ApiError } from "@/shared/lib/api-client";
import { toast } from "@/shared/lib/toast";
import { useCreateAdjustment, useWitnesses } from "../hooks/use-pharmacy";
import type { AdjustmentBody, PharmacyBatchSummary } from "../types";

type AdjustmentKind = AdjustmentBody["kind"];

const ADJUSTMENT_KINDS: { value: AdjustmentKind; label: string }[] = [
  { value: "COUNT", label: "Physical count (set batch quantity)" },
  { value: "ADD", label: "Add stock (opening / found)" },
  { value: "REMOVE", label: "Remove stock (damage / shortage)" },
  { value: "WRITE_OFF_EXPIRED", label: "Write off expired stock" },
  { value: "WASTAGE", label: "Wastage / destroyed (needs witness)" },
];

export function AdjustStockDialog({
  batch,
  onClose,
}: {
  batch: PharmacyBatchSummary | null;
  onClose: () => void;
}) {
  const adjust = useCreateAdjustment();
  const [kind, setKind] = useState<AdjustmentKind>(() =>
    batch?.isExpired ? "WRITE_OFF_EXPIRED" : "COUNT",
  );
  const [qtyText, setQtyText] = useState(() => (batch ? String(batch.quantity) : ""));
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [witnessSearch, setWitnessSearch] = useState("");
  const [witnessId, setWitnessId] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const witnesses = useWitnesses(witnessSearch);

  if (!batch) return null;

  const isRemoval = kind === "REMOVE" || kind === "WRITE_OFF_EXPIRED" || kind === "WASTAGE";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const trimmedQty = qtyText.trim();
    if (!/^\d+$/.test(trimmedQty)) {
      setFormError("Enter a whole number.");
      return;
    }
    const num = Number(trimmedQty);
    if (kind !== "COUNT" && num <= 0) {
      setFormError("Enter a quantity greater than 0.");
      return;
    }
    if (isRemoval && num > batch.quantity) {
      setFormError(`Batch has only ${batch.quantity} units in stock.`);
      return;
    }
    if (!reason.trim()) {
      setFormError("Enter a reason for this adjustment.");
      return;
    }
    if (kind === "WASTAGE" && !witnessId) {
      setFormError("Select a staff witness for wastage.");
      return;
    }

    const quantityChange = isRemoval ? -num : num;
    try {
      const res = await adjust.mutateAsync({
        medicineId: batch.medicineId,
        batchId: batch.id,
        kind,
        reason: reason.trim(),
        quantityChange,
        note: note.trim() || null,
        witnessId: kind === "WASTAGE" ? witnessId : null,
      });
      toast(`Stock adjusted (${res.adjustmentNumber})`);
      onClose();
    } catch (err) {
      setFormError(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : "Could not save stock adjustment",
      );
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Adjust stock — ${batch.medicineName}`}
      description={`Batch ${batch.batchNumber} · Currently ${batch.quantity} in stock`}
      footer={
        <>
          <Button variant="secondary" type="button" onClick={onClose} disabled={adjust.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="batch-adjust-form" disabled={adjust.isPending}>
            {adjust.isPending ? "Saving…" : "Save adjustment"}
          </Button>
        </>
      }
    >
      <form
        id="batch-adjust-form"
        onSubmit={handleSubmit}
        noValidate
        className="flex flex-col gap-4"
      >
        {formError && (
          <Alert tone="critical" title="Adjustment not saved">
            {formError}
          </Alert>
        )}

        <Field label="Adjustment type" htmlFor="adj-kind" required>
          <Select
            id="adj-kind"
            value={kind}
            onChange={(e) => {
              const next = e.target.value as AdjustmentKind;
              setKind(next);
              if (next === "COUNT" || next === "WRITE_OFF_EXPIRED") {
                setQtyText(String(batch.quantity));
              } else {
                setQtyText("");
              }
            }}
          >
            {ADJUSTMENT_KINDS.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </Select>
        </Field>

        <Field
          label={
            kind === "COUNT"
              ? "Counted quantity on shelf"
              : isRemoval
                ? "Quantity to remove"
                : "Quantity to add"
          }
          htmlFor="adj-qty"
          required
          hint={kind === "COUNT" ? `Will adjust by difference from ${batch.quantity}` : undefined}
        >
          <Input
            id="adj-qty"
            inputMode="numeric"
            className="font-mono"
            value={qtyText}
            onChange={(e) => setQtyText(e.target.value)}
          />
        </Field>

        {kind === "WASTAGE" && (
          <Field label="Witness (staff member)" htmlFor="adj-witness" required>
            <Combobox
              id="adj-witness"
              value={witnessId}
              onChange={setWitnessId}
              onSearchChange={setWitnessSearch}
              loading={witnesses.isPending} error={witnesses.error?.message}
              placeholder="Search staff name"
              emptyMessage="No matching staff found."
              options={(witnesses.data ?? []).map((w) => ({
                value: w.id,
                label: w.fullName,
              }))}
            />
          </Field>
        )}

        <Field label="Reason" htmlFor="adj-reason" required>
          <Input
            id="adj-reason"
            maxLength={200}
            placeholder="e.g. Monthly cycle count, broken vials, expired"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>

        <Field label="Note (optional)" htmlFor="adj-note">
          <Textarea
            id="adj-note"
            rows={2}
            maxLength={300}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
      </form>
    </Dialog>
  );
}
