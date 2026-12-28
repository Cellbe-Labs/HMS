"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { Dialog } from "@/shared/components/dialog";
import { Checkbox, Field, Input } from "@/shared/components/field";
import { toast } from "@/shared/lib/toast";
import { useCreateOpdTemplate } from "../hooks/use-opd";
import { opdTemplateSchema } from "../schemas/opd-schemas";

interface TemplateMedicineRow {
  medicine: string;
  dose: string;
  frequency: string;
  duration: string;
  instructions?: string;
}

export function SaveTemplateDialog({
  open,
  onClose,
  diagnosis,
  icd10Code,
  advice,
  medicines,
}: {
  open: boolean;
  onClose: () => void;
  diagnosis: string;
  icd10Code: string;
  advice: string;
  medicines: TemplateMedicineRow[];
}) {
  const createTemplate = useCreateOpdTemplate();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(opdTemplateSchema),
    defaultValues: { name: diagnosis.trim().slice(0, 80) || "", isShared: true },
  });

  const submit = handleSubmit((values) => {
    setFormError(null);
    const validMeds = medicines
      .filter((m) => m.medicine.trim() && m.dose.trim() && m.frequency.trim() && m.duration.trim())
      .map((m) => ({
        medicine: m.medicine.trim(),
        dose: m.dose.trim(),
        frequency: m.frequency.trim(),
        duration: m.duration.trim(),
        instructions: m.instructions?.trim() || null,
      }));
    if (validMeds.length === 0) {
      setFormError("Fill at least one complete medicine row before saving a template.");
      return;
    }
    createTemplate.mutate(
      {
        name: values.name,
        diagnosis: diagnosis.trim() || null,
        icd10Code: icd10Code.trim().toUpperCase() || null,
        advice: advice.trim() || null,
        isShared: values.isShared,
        medicines: validMeds,
      },
      {
        onSuccess: (created) => {
          toast(`Saved prescription template "${created.name}"`);
          reset();
          onClose();
        },
        onError: (err) =>
          setFormError(err instanceof Error ? err.message : "Could not save template"),
      },
    );
  });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Save prescription as template"
      description="Reuse these medicines (along with diagnosis, ICD-10 code, and advice) on future OPD visits."
      footer={
        <>
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="opd-save-template-form" disabled={createTemplate.isPending}>
            {createTemplate.isPending ? "Saving…" : "Save template"}
          </Button>
        </>
      }
    >
      <form
        id="opd-save-template-form"
        onSubmit={submit}
        noValidate
        className="flex flex-col gap-4"
      >
        {formError && (
          <Alert tone="critical" title="Template not saved">
            {formError}
          </Alert>
        )}
        <Field label="Template name" htmlFor="opd-tpl-name" required error={errors.name?.message}>
          <Input
            id="opd-tpl-name"
            placeholder="e.g. Viral URI Adult"
            invalid={!!errors.name}
            {...register("name")}
          />
        </Field>
        <Checkbox
          id="opd-tpl-shared"
          label="Share with all doctors in this branch"
          {...register("isShared")}
        />
      </form>
    </Dialog>
  );
}
