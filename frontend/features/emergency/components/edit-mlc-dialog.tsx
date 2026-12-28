"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { Dialog } from "@/shared/components/dialog";
import { Field, Input, Textarea } from "@/shared/components/field";
import { applyApiErrors } from "@/shared/lib/forms";
import { toast } from "@/shared/lib/toast";
import { useUpdateMlc } from "../hooks/use-emergency";
import {
  mlcDetailsSchema,
  type MlcDetailsInput,
  type MlcDetailsValues,
} from "../schemas/mlc-schemas";
import type { Mlc } from "../types";

export function EditMlcDialog({
  caseId,
  mlc,
  open,
  onClose,
}: {
  caseId: string;
  mlc: Mlc;
  open: boolean;
  onClose: () => void;
}) {
  const update = useUpdateMlc(caseId);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<MlcDetailsInput, unknown, MlcDetailsValues>({
    resolver: zodResolver(mlcDetailsSchema),
    values: {
      injuryDescription: mlc.injuryDescription ?? "",
      broughtByName: mlc.broughtByName ?? "",
      broughtByRelation: mlc.broughtByRelation ?? "",
      broughtByPhone: mlc.broughtByPhone ?? "",
    },
  });

  const submit = handleSubmit((values) => {
    setFormError(null);
    update.mutate(
      { ...values, version: mlc.version },
      {
        onSuccess: () => {
          onClose();
          toast(`Updated details on ${mlc.mlcNumber}`);
        },
        onError: (e) =>
          setFormError(
            applyApiErrors(e, setError, [
              "injuryDescription",
              "broughtByName",
              "broughtByRelation",
              "broughtByPhone",
            ]),
          ),
      },
    );
  });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Update details on ${mlc.mlcNumber}`}
      description="Add or correct examined injury notes and brought-by details. Type and MLC reason are locked."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="mlc-edit-form" disabled={update.isPending}>
            {update.isPending ? "Saving…" : "Save changes"}
          </Button>
        </>
      }
    >
      <form id="mlc-edit-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        {formError && (
          <Alert tone="warning" title="Changes not saved">
            {formError}
          </Alert>
        )}
        <Field
          label="Injuries seen"
          htmlFor="mlc-edit-injury"
          hint="Site, size and kind of each injury, as examined"
          error={errors.injuryDescription?.message}
        >
          <Textarea id="mlc-edit-injury" rows={4} {...register("injuryDescription")} />
        </Field>
        <fieldset className="grid gap-4 sm:grid-cols-3">
          <legend className="mb-2 text-label font-semibold">Brought by</legend>
          <Field label="Name" htmlFor="mlc-edit-by-name">
            <Input id="mlc-edit-by-name" autoComplete="off" {...register("broughtByName")} />
          </Field>
          <Field label="Relation" htmlFor="mlc-edit-by-rel" hint="e.g. Brother, Passer-by, Police">
            <Input id="mlc-edit-by-rel" {...register("broughtByRelation")} />
          </Field>
          <Field label="Phone" htmlFor="mlc-edit-by-phone" error={errors.broughtByPhone?.message}>
            <Input
              id="mlc-edit-by-phone"
              inputMode="tel"
              className="font-mono"
              invalid={!!errors.broughtByPhone}
              {...register("broughtByPhone")}
            />
          </Field>
        </fieldset>
      </form>
    </Dialog>
  );
}
