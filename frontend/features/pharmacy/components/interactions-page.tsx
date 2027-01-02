"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Plus } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { DataTable, type Column } from "@/shared/components/data-table";
import { Dialog } from "@/shared/components/dialog";
import { Field, Input, Select } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { SearchInput } from "@/shared/components/search-input";
import { SkeletonList } from "@/shared/components/skeleton";
import { StatusPill } from "@/shared/components/status-pill";
import { Tabs } from "@/shared/components/tabs";
import { useListState } from "@/shared/hooks/use-list-state";
import { usePermission } from "@/shared/hooks/use-permission";
import { applyApiErrors } from "@/shared/lib/forms";
import { toast } from "@/shared/lib/toast";
import { useCreateInteraction, useInteractions, useMedicineSafety, useSaveMedicineSafety, useUpdateInteraction } from "../hooks/use-safety";
import {
  interactionSchema,
  interactionToBody,
  limitsToBody,
  medicineLimitsSchema,
  type InteractionFormValues,
  type MedicineLimitsValues,
} from "../schemas/safety-schemas";
import { SEVERITY_INFO, type InteractionSeverity, type PharmacyInteraction } from "../safety-types";
import { MedicinePicker } from "./pickers";
import { useTabParam } from "@/shared/hooks/use-tab-param";

const SEVERITIES = Object.keys(SEVERITY_INFO) as InteractionSeverity[];

function InteractionDialog({ row, open, onClose }: { row: PharmacyInteraction | null; open: boolean; onClose: () => void }) {
  const create = useCreateInteraction();
  const update = useUpdateInteraction();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<InteractionFormValues>({
    resolver: zodResolver(interactionSchema),
    defaultValues: { genericA: row?.genericA ?? "", genericB: row?.genericB ?? "", severity: row?.severity ?? "MAJOR", message: row?.message ?? "" },
  });
  const onSubmit = handleSubmit((values) => {
    setFormError(null);
    const done = {
      onSuccess: () => {
        toast(row ? "Interaction saved" : "Interaction added");
        onClose();
      },
      onError: (error: unknown) => setFormError(applyApiErrors(error, setError, ["genericA", "genericB", "severity", "message"])),
    };
    if (row) update.mutate({ id: row.id, body: { version: row.version, severity: values.severity, message: values.message } }, done);
    else create.mutate(interactionToBody(values), done);
  });
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={row ? "Edit interaction" : "Add interaction"}
      description="Use generic names, for example warfarin and aspirin. The order does not matter."
      footer={
        <>
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="interaction-form" disabled={create.isPending || update.isPending}>
            {row ? "Save interaction" : "Add interaction"}
          </Button>
        </>
      }
    >
      <form id="interaction-form" onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
        {formError && (
          <div className="sm:col-span-2">
            <Alert tone="critical" title="Not saved">
              {formError}
            </Alert>
          </div>
        )}
        <Field label="First generic name" htmlFor="int-a" required error={errors.genericA?.message}>
          <Input id="int-a" invalid={!!errors.genericA} disabled={!!row} {...register("genericA")} />
        </Field>
        <Field label="Second generic name" htmlFor="int-b" required error={errors.genericB?.message}>
          <Input id="int-b" invalid={!!errors.genericB} disabled={!!row} {...register("genericB")} />
        </Field>
        <Field label="Severity" htmlFor="int-sev" required error={errors.severity?.message} hint="Major and Do not combine stop a sale until a reason is given.">
          <Select id="int-sev" {...register("severity")}>
            {SEVERITIES.map((s) => (
              <option key={s} value={s}>
                {SEVERITY_INFO[s].label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="What happens, and what to do" htmlFor="int-msg" required error={errors.message?.message} className="sm:col-span-2">
          <Input id="int-msg" invalid={!!errors.message} {...register("message")} />
        </Field>
      </form>
    </Dialog>
  );
}

function LimitsForm({ medicineId }: { medicineId: string }) {
  const limits = useMedicineSafety(medicineId);
  const save = useSaveMedicineSafety();
  const [formError, setFormError] = useState<string | null>(null);
  const data = limits.data;
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<MedicineLimitsValues>({
    resolver: zodResolver(medicineLimitsSchema),
    values: data ? { maxDailyDose: data.maxDailyDose?.toString() ?? "", minAgeYears: data.minAgeYears?.toString() ?? "", pregnancyCategory: data.pregnancyCategory ?? "" } : undefined,
  });
  if (limits.isError) return <Alert tone="critical" title="Limits could not load">{limits.error.message}</Alert>;
  if (!data) return <SkeletonList rows={2} label="Loading the limits" />;
  const onSubmit = handleSubmit((values) => {
    setFormError(null);
    save.mutate(
      { medicineId, body: limitsToBody(values, data.version) },
      {
        onSuccess: () => toast("Limits saved"),
        onError: (error) => setFormError(applyApiErrors(error, setError, ["maxDailyDose", "minAgeYears", "pregnancyCategory"])),
      },
    );
  });
  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4 rounded-md border border-border bg-surface p-4 sm:grid-cols-4">
      {formError && (
        <div className="sm:col-span-4">
          <Alert tone="critical" title="Not saved">
            {formError}
          </Alert>
        </div>
      )}
      <Field label="Most units in a day" htmlFor="lim-dose" error={errors.maxDailyDose?.message} hint="Tablets or ml. Empty: no limit.">
        <Input id="lim-dose" inputMode="numeric" className="font-mono" invalid={!!errors.maxDailyDose} {...register("maxDailyDose")} />
      </Field>
      <Field label="Not for under (years)" htmlFor="lim-age" error={errors.minAgeYears?.message}>
        <Input id="lim-age" inputMode="numeric" className="font-mono" invalid={!!errors.minAgeYears} {...register("minAgeYears")} />
      </Field>
      <Field label="Pregnancy category" htmlFor="lim-preg" error={errors.pregnancyCategory?.message} hint="D and X ask the pharmacist to confirm for women aged 12 to 50.">
        <Select id="lim-preg" {...register("pregnancyCategory")}>
          <option value="">Not set</option>
          {["A", "B", "C", "D", "X"].map((c) => (
            <option key={c} value={c}>
              Category {c}
            </option>
          ))}
        </Select>
      </Field>
      <div className="flex items-end">
        <Button type="submit" disabled={save.isPending}>
          Save limits
        </Button>
      </div>
    </form>
  );
}

function DoseLimits() {
  const [medicineId, setMedicineId] = useState("");
  return (
    <div className="flex flex-col gap-4">
      <p className="text-ink-muted">Optional limits for one medicine. The sale check uses them with the patient&apos;s age and the dose written on the prescription.</p>
      <Field label="Medicine" htmlFor="limits-medicine">
        <MedicinePicker id="limits-medicine" value={medicineId} onChange={setMedicineId} includeInactive />
      </Field>
      {medicineId && <LimitsForm key={medicineId} medicineId={medicineId} />}
    </div>
  );
}

function InteractionTable() {
  const canManage = usePermission("pharmacy.medicines.manage");
  const list = useListState({ filters: { severity: "" } });
  const rows = useInteractions({ page: list.query.page, pageSize: list.query.pageSize, search: list.query.search, severity: (list.filters.severity || undefined) as InteractionSeverity | undefined });
  const update = useUpdateInteraction();
  // undefined: closed; null: adding; a row: editing.
  const [editing, setEditing] = useState<PharmacyInteraction | null | undefined>(undefined);

  const columns: Column<PharmacyInteraction>[] = [
    { key: "pair", header: "Medicines", cell: (r) => <span className="font-semibold">{r.genericA} + {r.genericB}</span> },
    { key: "sev", header: "Severity", cell: (r) => <StatusPill tone={SEVERITY_INFO[r.severity].tone}>{SEVERITY_INFO[r.severity].label}</StatusPill> },
    { key: "msg", header: "What happens", cell: (r) => r.message },
    { key: "on", header: "Status", cell: (r) => <StatusPill tone={r.isActive ? "success" : "neutral"}>{r.isActive ? "In use" : "Switched off"}</StatusPill> },
  ];
  return (
    <>
      <Alert tone="info" title="A starter list, reviewed by a pharmacist before use">
        The first rows were added as a draft. Check each one, edit the wording or severity, and switch off any that do not fit your practice.
      </Alert>
      {update.error && (
        <Alert tone="critical" title="Status not changed">
          {update.error.message}
        </Alert>
      )}
      <DataTable
        caption="Drug interactions"
        columns={columns}
        rows={rows.data?.data}
        rowKey={(r) => r.id}
        loading={rows.isPending}
        busy={rows.isPlaceholderData}
        error={rows.error?.message}
        pagination={rows.data && { ...rows.data.meta, onPageChange: list.setPage }}
        emptyMessage={list.debouncedSearch ? "No interaction matches." : "No interactions yet."}
        toolbar={
          <>
            <SearchInput label="Search interactions" placeholder="Generic name" value={list.search} onChange={list.setSearch} />
            <Select aria-label="Severity" className="max-w-48" value={list.filters.severity} onChange={(e) => list.setFilter("severity", e.target.value)}>
              <option value="">All severities</option>
              {SEVERITIES.map((s) => (
                <option key={s} value={s}>
                  {SEVERITY_INFO[s].label}
                </option>
              ))}
            </Select>
            {canManage && (
              <Button onClick={() => setEditing(null)}>
                <Plus size={18} aria-hidden /> Add interaction
              </Button>
            )}
          </>
        }
        actions={
          canManage
            ? (r) => (
                <div className="flex justify-end gap-1">
                  <Button variant="ghost" size="sm" onClick={() => setEditing(r)}>
                    Edit
                  </Button>
                  <Button variant="ghost" size="sm" disabled={update.isPending} onClick={() => update.mutate({ id: r.id, body: { version: r.version, isActive: !r.isActive } })}>
                    {r.isActive ? "Switch off" : "Switch on"}
                  </Button>
                </div>
              )
            : undefined
        }
      />
      {editing !== undefined && <InteractionDialog key={editing?.id ?? "new"} row={editing} open onClose={() => setEditing(undefined)} />}
    </>
  );
}

export function InteractionsPage() {
  const canManage = usePermission("pharmacy.medicines.manage");
  const [tab, setTab] = useTabParam<"pairs" | "limits">("pairs", ["pairs",  "limits"]);
  return (
    <>
      <PageHeader title="Drug safety" description="Interactions and dose limits checked at every sale and dispense" />
      <Tabs
        label="Drug safety"
        active={tab}
        onChange={setTab}
        tabs={[
          { key: "pairs", label: "Interactions", content: <InteractionTable /> },
          ...(canManage ? [{ key: "limits" as const, label: "Dose and age limits", content: <DoseLimits /> }] : []),
        ]}
      />
    </>
  );
}
