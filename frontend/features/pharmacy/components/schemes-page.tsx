"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Plus } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { ConfirmDialog } from "@/shared/components/confirm-dialog";
import { DataTable, type Column } from "@/shared/components/data-table";
import { DatePicker } from "@/shared/components/date-picker";
import { Dialog } from "@/shared/components/dialog";
import { Checkbox, Field, Input, Select } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { StatusPill } from "@/shared/components/status-pill";
import { useListState } from "@/shared/hooks/use-list-state";
import { usePermission } from "@/shared/hooks/use-permission";
import { formatDate } from "@/shared/lib/format";
import { toast } from "@/shared/lib/toast";
import { formErrorOf } from "../api/pharmacy-api";
import { useCreateScheme, useDeleteScheme, useSchemes, useUpdateScheme } from "../hooks/use-pricing";
import { schemeFormToBody, schemeSchema, type SchemeFormInput, type SchemeValues } from "../schemas/pricing-schemas";
import type { PharmacyScheme } from "../types";
import { MedicinePicker } from "./pickers";

function SchemeForm({ scheme, onClose }: { scheme: PharmacyScheme | null; onClose: () => void }) {
  const create = useCreateScheme();
  const update = useUpdateScheme();
  const [formError, setFormError] = useState<{ title: string; message: string } | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    watch,
    formState: { errors },
  } = useForm<SchemeFormInput, unknown, SchemeValues>({
    resolver: zodResolver(schemeSchema),
    defaultValues: {
      medicineId: scheme?.medicineId ?? "",
      buyQty: String(scheme?.buyQty ?? ""),
      freeQty: String(scheme?.freeQty ?? ""),
      fromDate: scheme?.fromDate ?? new Date().toISOString().slice(0, 10),
      toDate: scheme?.toDate ?? "",
      isActive: scheme?.isActive ?? true,
    },
  });
  const medicineId = watch("medicineId");
  const onSubmit = handleSubmit((values) => {
    setFormError(null);
    const body = schemeFormToBody(values);
    const done = {
      onSuccess: () => {
        toast(scheme ? "Scheme saved" : "Scheme added");
        onClose();
      },
      onError: (error: unknown) => setFormError(formErrorOf(error, setError, ["medicineId", "buyQty", "freeQty", "fromDate", "toDate"])),
    };
    if (scheme) {
      const { medicineId: _m, ...rest } = body;
      update.mutate({ id: scheme.id, body: { ...rest, version: scheme.version } }, done);
    } else create.mutate(body, done);
  });
  return (
    <form id="scheme-form" onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
      {formError && (
        <div className="sm:col-span-2">
          <Alert tone="critical" title={formError.title}>
            {formError.message}
          </Alert>
        </div>
      )}
      <Field label="Medicine" htmlFor="sch-medicine" required error={errors.medicineId?.message} className="sm:col-span-2">
        <MedicinePicker id="sch-medicine" value={medicineId} selectedLabel={scheme?.medicineName ?? undefined} disabled={Boolean(scheme)} invalid={!!errors.medicineId} onChange={(v) => setValue("medicineId", v, { shouldValidate: true })} />
      </Field>
      <Field label="Customer buys" htmlFor="sch-buy" required error={errors.buyQty?.message}>
        <Input id="sch-buy" inputMode="numeric" className="font-mono" invalid={!!errors.buyQty} {...register("buyQty")} />
      </Field>
      <Field label="Gets free" htmlFor="sch-free" required error={errors.freeQty?.message}>
        <Input id="sch-free" inputMode="numeric" className="font-mono" invalid={!!errors.freeQty} {...register("freeQty")} />
      </Field>
      <Field label="From" htmlFor="sch-from" required error={errors.fromDate?.message}>
        <DatePicker id="sch-from" invalid={!!errors.fromDate} {...register("fromDate")} />
      </Field>
      <Field label="Until" htmlFor="sch-to" hint="Blank: no end date." error={errors.toDate?.message}>
        <DatePicker id="sch-to" invalid={!!errors.toDate} {...register("toDate")} />
      </Field>
      <div className="sm:col-span-2">
        <Checkbox id="sch-active" label="Running" description="A scheme that is not running gives nothing free." {...register("isActive")} />
      </div>
      <div className="flex justify-end gap-2 sm:col-span-2">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={create.isPending || update.isPending}>
          {create.isPending || update.isPending ? "Saving…" : scheme ? "Save scheme" : "Add scheme"}
        </Button>
      </div>
    </form>
  );
}

// Free-goods schemes: buy X of a medicine, get Y free, between two dates.
export function SchemesPage() {
  const canManage = usePermission("pharmacy.pricing.manage");
  const list = useListState({ filters: { show: "" } });
  const schemes = useSchemes({ page: list.query.page, pageSize: list.query.pageSize, isActive: list.filters.show === "" ? undefined : list.filters.show === "active" });
  const [editing, setEditing] = useState<PharmacyScheme | null | undefined>(undefined);
  const [removing, setRemoving] = useState<PharmacyScheme | null>(null);
  const remove = useDeleteScheme();
  const update = useUpdateScheme();

  const columns: Column<PharmacyScheme>[] = [
    { key: "medicine", header: "Medicine", cell: (s) => (<div><div className="font-semibold">{s.medicineName ?? "—"}</div><div className="font-mono text-caption text-ink-muted">{s.medicineCode}</div></div>) },
    { key: "offer", header: "Offer", cell: (s) => `Buy ${s.buyQty} get ${s.freeQty} free` },
    { key: "from", header: "From", cell: (s) => <span className="font-mono whitespace-nowrap">{formatDate(s.fromDate, "UTC")}</span> },
    { key: "to", header: "Until", cell: (s) => <span className="font-mono whitespace-nowrap">{s.toDate ? formatDate(s.toDate, "UTC") : "No end date"}</span> },
    { key: "status", header: "Status", cell: (s) => <StatusPill tone={s.isActive ? "success" : "neutral"}>{s.isActive ? "Running" : "Stopped"}</StatusPill> },
  ];

  return (
    <>
      <PageHeader
        title="Schemes"
        description="Free medicines on a quantity bought, given at the counter and on dispense"
        actions={
          canManage && (
            <Button onClick={() => setEditing(null)}>
              <Plus size={18} aria-hidden /> Add scheme
            </Button>
          )
        }
      />
      {update.error && (
        <Alert tone="critical" title="Scheme not changed">
          {update.error.message}
        </Alert>
      )}
      <DataTable
        caption="Schemes"
        columns={columns}
        rows={schemes.data?.data}
        rowKey={(s) => s.id}
        loading={schemes.isPending}
        busy={schemes.isPlaceholderData}
        error={schemes.error?.message}
        pagination={schemes.data && { ...schemes.data.meta, onPageChange: list.setPage }}
        emptyMessage="No schemes yet."
        actionsHeader="Actions"
        actions={
          canManage
            ? (s) => (
                <div className="flex justify-end gap-1">
                  <Button variant="ghost" size="sm" onClick={() => setEditing(s)}>
                    Edit
                  </Button>
                  <Button variant="ghost" size="sm" disabled={update.isPending} onClick={() => update.mutate({ id: s.id, body: { isActive: !s.isActive, version: s.version } }, { onSuccess: () => toast(s.isActive ? "Scheme stopped" : "Scheme running") })}>
                    {s.isActive ? "Stop scheme" : "Run scheme"}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setRemoving(s)}>
                    Remove
                  </Button>
                </div>
              )
            : undefined
        }
        toolbar={
          <Select aria-label="Which schemes" className="max-w-48" value={list.filters.show} onChange={(e) => list.setFilter("show", e.target.value)}>
            <option value="">All schemes</option>
            <option value="active">Running</option>
            <option value="inactive">Stopped</option>
          </Select>
        }
      />
      <Dialog open={editing !== undefined} onClose={() => setEditing(undefined)} title={editing ? `Edit scheme for ${editing.medicineName ?? "medicine"}` : "Add scheme"}>
        {editing !== undefined && <SchemeForm key={editing?.id ?? "new"} scheme={editing} onClose={() => setEditing(undefined)} />}
      </Dialog>
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title="Remove this scheme?"
        confirmLabel="Remove scheme"
        tone="danger"
        pending={remove.isPending}
        error={remove.error?.message}
        onConfirm={() => removing && remove.mutate(removing.id, { onSuccess: () => (toast("Scheme removed"), setRemoving(null)) })}
      >
        Free units already given stay on their sales.
      </ConfirmDialog>
    </>
  );
}
