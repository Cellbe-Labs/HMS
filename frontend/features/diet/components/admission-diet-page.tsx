"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import type { ReactNode } from "react";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import type { z } from "zod";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { Card } from "@/shared/components/card";
import { Dialog } from "@/shared/components/dialog";
import { Checkbox, Field, Input, Select, Textarea } from "@/shared/components/field";
import { DateTimePicker } from "@/shared/components/date-picker";
import { PageHeader } from "@/shared/components/page-header";
import { PageSkeleton } from "@/shared/components/skeleton";
import { StatusPill } from "@/shared/components/status-pill";
import { usePermission } from "@/shared/hooks/use-permission";
import { applyApiErrors } from "@/shared/lib/forms";
import { formatDateTime } from "@/shared/lib/format";
import { AsyncCombobox } from "@/shared/components/async-combobox";
import { PICKER_PAGE_SIZE } from "@/shared/hooks/use-async-picker";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { useAdmissionDiet, useCreateDietOrder, useDietTypes, useStopDietOrder } from "../hooks/use-diet";
import { dietOrderSchema, dietOrderToBody, stopReasonSchema, type DietOrderFormInput, type DietOrderFormValues } from "../schemas/diet-schemas";
import { DIET_MEALS, DIET_TEXTURES, MEAL_LABELS, TEXTURE_LABELS, type DietOrder } from "../types";

function useDietTypeOptions({ search, enabled }: { search: string; enabled: boolean }) {
  const q = useDietTypes({ page: 1, pageSize: PICKER_PAGE_SIZE, search: search || undefined }, { enabled });
  return { options: (q.data?.data ?? []).map((t) => ({ value: t.id, label: t.name })), isPending: q.isPending, isError: q.isError };
}

function OrderForm({ admissionId, hasActive }: { admissionId: string; hasActive: boolean }) {
  const create = useCreateDietOrder(admissionId);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<DietOrderFormInput, unknown, DietOrderFormValues>({
    resolver: zodResolver(dietOrderSchema),
    defaultValues: { dietTypeId: "", texture: "NORMAL", restrictions: "", meals: ["BREAKFAST", "LUNCH", "SNACKS", "DINNER"], startAt: "", endAt: "", notes: "" },
  });
  const submit = handleSubmit((values) => {
    setFormError(null);
    create.mutate(dietOrderToBody(values), {
      onSuccess: (o) => {
        toast(`${o.dietType.name} diet ordered`);
        reset();
      },
      onError: (error) => setFormError(applyApiErrors(error, setError, ["dietTypeId", "restrictions", "startAt", "endAt", "notes"])),
    });
  });
  return (
    <Card title="Order a diet" description={hasActive ? "The new order replaces the current one." : "Untick every meal for nil by mouth."}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        {formError && (
          <Alert tone="warning" title="Diet not ordered">
            {formError}
          </Alert>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Diet"
            htmlFor="diet-order-type"
            required
            error={errors.dietTypeId?.message}
          >
            <Controller control={control} name="dietTypeId" render={({ field }) => <AsyncCombobox id="diet-order-type" invalid={!!errors.dietTypeId} placeholder="Type a diet" emptyMessage="No diet type matches. Add one under Diet types." useOptions={useDietTypeOptions} {...field} />} />
          </Field>
          <Field label="Texture" htmlFor="diet-order-texture">
            <Select id="diet-order-texture" {...register("texture")}>
              {DIET_TEXTURES.map((t) => (
                <option key={t} value={t}>
                  {TEXTURE_LABELS[t]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <fieldset className="flex flex-wrap gap-4">
          <legend className="mb-1 text-label font-medium">Meals</legend>
          {DIET_MEALS.map((m) => (
            <Checkbox key={m} id={`diet-meal-${m}`} label={MEAL_LABELS[m]} value={m} {...register("meals")} />
          ))}
        </fieldset>
        <Field label="Restrictions (optional)" htmlFor="diet-order-restrictions" hint="e.g. Low salt, 1 L fluid a day" error={errors.restrictions?.message}>
          <Input id="diet-order-restrictions" {...register("restrictions")} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Start (optional)" htmlFor="diet-order-start" hint="Now if blank" error={errors.startAt?.message}>
            <DateTimePicker id="diet-order-start" className="font-mono" {...register("startAt")} />
          </Field>
          <Field label="End (optional)" htmlFor="diet-order-end" error={errors.endAt?.message}>
            <DateTimePicker id="diet-order-end" className="font-mono" invalid={!!errors.endAt} {...register("endAt")} />
          </Field>
        </div>
        <Field label="Notes for the kitchen (optional)" htmlFor="diet-order-notes">
          <Textarea id="diet-order-notes" rows={2} {...register("notes")} />
        </Field>
        <div>
          <Button type="submit" disabled={create.isPending}>
            Order diet
          </Button>
        </div>
      </form>
    </Card>
  );
}

function StopOrderDialog({ order, onClose }: { order: DietOrder; onClose: () => void }) {
  const stop = useStopDietOrder(order.admissionId);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<z.input<typeof stopReasonSchema>, unknown, z.output<typeof stopReasonSchema>>({ resolver: zodResolver(stopReasonSchema), defaultValues: { reason: "" } });
  const submit = handleSubmit(({ reason }) =>
    stop.mutate(
      { id: order.id, version: order.version, reason },
      {
        onSuccess: () => {
          toast("Diet order stopped");
          onClose();
        },
      },
    ),
  );
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Stop ${order.dietType.name} diet?`}
      description="The kitchen stops sending meals at once."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Keep the order
          </Button>
          <Button variant="danger" type="submit" form="stop-diet-form" disabled={stop.isPending}>
            Stop diet
          </Button>
        </>
      }
    >
      <form id="stop-diet-form" onSubmit={submit} noValidate className="flex flex-col gap-3">
        {stop.error && (
          <Alert tone="critical" title="Not stopped">
            {stop.error.message}
          </Alert>
        )}
        <Field label="Reason" htmlFor="stop-diet-reason" required error={errors.reason?.message}>
          <Input id="stop-diet-reason" invalid={!!errors.reason} {...register("reason")} />
        </Field>
      </form>
    </Dialog>
  );
}

function statusPill(o: DietOrder) {
  if (o.inForce) return <StatusPill tone="success">In force</StatusPill>;
  if (o.status === "ACTIVE") return <StatusPill tone="neutral">Ended at discharge</StatusPill>;
  return <StatusPill tone="neutral">{o.status === "SUPERSEDED" ? "Replaced" : "Stopped"}</StatusPill>;
}

// The diet orders of one admission. `banner` is the patients feature's PatientBanner.
// `embedded`: shown inside the stay, so the banner and header are dropped.
export function AdmissionDietPage({ admissionId, banner, embedded }: { admissionId: string; banner?: ReactNode; embedded?: boolean }) {
  const { hospital } = useSessionInfo();
  const diet = useAdmissionDiet(admissionId);
  const canOrder = usePermission("diet.orders.manage");
  const [stopping, setStopping] = useState<DietOrder | null>(null);

  if (diet.isPending) return <PageSkeleton variant="patient" />;
  if (diet.error) return <Alert tone="critical" title="Diet orders could not load">{diet.error.message}</Alert>;
  const { admission, allergies, orders } = diet.data;
  const admitted = admission.status === "ADMITTED";

  return (
    <div className="flex flex-col gap-4">
      {!embedded && banner}
      {!embedded && <PageHeader backHref={`/ipd/${admissionId}`} title="Diet" description={`Admission ${admission.admissionNumber}, ${admission.wardName} bed ${admission.bedCode}`} />}
      {allergies.length > 0 && (
        <Alert tone="critical" title="Allergies">
          {allergies.join(", ")}
        </Alert>
      )}
      {!admitted && (
        <Alert tone="info" title="Discharged">
          This patient has been discharged. Diet orders have ended.
        </Alert>
      )}
      {admitted && canOrder && <OrderForm admissionId={admissionId} hasActive={orders.some((o) => o.inForce)} />}
      <Card title="Diet orders">
        {orders.length === 0 ? (
          <p className="text-ink-muted">No diet ordered yet.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {orders.map((o) => (
              <li key={o.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div className="flex flex-col gap-1">
                  <span className="flex flex-wrap items-center gap-2 font-medium">
                    {o.dietType.name}, {TEXTURE_LABELS[o.texture].toLowerCase()} {statusPill(o)}
                  </span>
                  <span className="text-label">{o.meals.length > 0 ? o.meals.map((m) => MEAL_LABELS[m]).join(", ") : "Nil by mouth"}</span>
                  {o.restrictions && <span className="text-label">Restrictions: {o.restrictions}</span>}
                  {o.notes && <span className="text-label text-ink-muted">{o.notes}</span>}
                  <span className="font-mono text-caption text-ink-muted">
                    {formatDateTime(o.startAt, hospital.timezone)} to {o.endAt ? formatDateTime(o.endAt, hospital.timezone) : "discharge"}, by {o.orderedBy.name ?? "staff"}
                  </span>
                  {o.endReason && <span className="text-caption text-ink-muted">Ended: {o.endReason}</span>}
                </div>
                {o.inForce && canOrder && (
                  <Button size="sm" variant="secondary" onClick={() => setStopping(o)}>
                    Stop diet
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
      {stopping && <StopOrderDialog order={stopping} onClose={() => setStopping(null)} />}
    </div>
  );
}
