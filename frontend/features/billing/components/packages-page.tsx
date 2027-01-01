"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Controller, useFieldArray, useForm, useWatch } from "react-hook-form";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { DataTable, type Column } from "@/shared/components/data-table";
import { Dialog } from "@/shared/components/dialog";
import { Checkbox, Field, Input, Textarea } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { SearchInput } from "@/shared/components/search-input";
import { StatusPill } from "@/shared/components/status-pill";
import { useListState } from "@/shared/hooks/use-list-state";
import { usePermission } from "@/shared/hooks/use-permission";
import { formatDate, formatMoney, formatRate, minorToInput } from "@/shared/lib/format";
import { applyApiErrors } from "@/shared/lib/forms";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { useApplyPackage, usePackages, useRemovePackage, useSavePackage } from "../hooks/use-billing";
import { packageSchema, type PackageFormInput, type PackageFormValues } from "../schemas/package-schemas";
import type { BillDetail, BillingPackage } from "../types";
import { ServicePicker } from "./bill-editor";

function toForm(p: BillingPackage | null): PackageFormInput {
  return {
    code: p?.code ?? "",
    name: p?.name ?? "",
    price: p ? minorToInput(p.priceMinor) : "",
    taxName: p?.taxName ?? "",
    taxPercent: p && p.taxRateBasisPoints > 0 ? String(p.taxRateBasisPoints / 100) : "",
    validityDays: String(p?.validityDays ?? 30),
    exclusions: p?.exclusions ?? "",
    isActive: p?.isActive ?? true,
    services: p?.services.map((s) => ({ serviceId: s.serviceId, name: s.name, quantity: String(s.quantity) })) ?? [],
  };
}

function PackageDialog({ pkg, onClose }: { pkg: BillingPackage | null; onClose: () => void }) {
  const { hospital } = useSessionInfo();
  const save = useSavePackage();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<PackageFormInput, unknown, PackageFormValues>({ resolver: zodResolver(packageSchema), defaultValues: toForm(pkg) });
  const services = useFieldArray({ control, name: "services" });
  const watched = useWatch({ control, name: "services" }) ?? [];
  const editing = pkg !== null;

  const submit = handleSubmit((body) => {
    setFormError(null);
    save.mutate(editing ? { ...body, id: pkg.id, version: pkg.version } : body, {
      onSuccess: (p) => {
        toast(editing ? `Saved ${p.name}` : `Added ${p.name}`);
        onClose();
      },
      onError: (error) => setFormError(applyApiErrors(error, setError, ["code", "name", "price", "validityDays"])),
    });
  });

  return (
    <Dialog
      open
      onClose={onClose}
      title={editing ? `Edit ${pkg.name}` : "Add package"}
      description="One price for the services it includes. Bills it is already on keep their copy."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="package-form" disabled={save.isPending}>
            {editing ? "Save changes" : "Add package"}
          </Button>
        </>
      }
    >
      <form id="package-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        {formError && (
          <Alert tone="critical" title="Not saved">
            {formError}
          </Alert>
        )}
        <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
          <Field label="Code" htmlFor="pkg-code" required error={errors.code?.message}>
            <Input id="pkg-code" className="font-mono uppercase" disabled={editing} invalid={!!errors.code} {...register("code")} />
          </Field>
          <Field label="Package name" htmlFor="pkg-name" required error={errors.name?.message}>
            <Input id="pkg-name" invalid={!!errors.name} {...register("name")} />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-4">
          <Field label={`Price (${hospital.currency})`} htmlFor="pkg-price" required error={errors.price?.message} hint="Before tax">
            <Input id="pkg-price" inputMode="decimal" className="font-mono" invalid={!!errors.price} {...register("price")} />
          </Field>
          <Field label="Tax (%)" htmlFor="pkg-tax" error={errors.taxPercent?.message} hint="Empty for none">
            <Input id="pkg-tax" inputMode="decimal" className="font-mono" invalid={!!errors.taxPercent} {...register("taxPercent")} />
          </Field>
          <Field label="Tax name" htmlFor="pkg-tax-name" hint="e.g. GST 5%">
            <Input id="pkg-tax-name" {...register("taxName")} />
          </Field>
          <Field label="Valid for (days)" htmlFor="pkg-days" required error={errors.validityDays?.message} hint="After it is applied">
            <Input id="pkg-days" inputMode="numeric" className="font-mono" invalid={!!errors.validityDays} {...register("validityDays")} />
          </Field>
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-section-title">Included services</legend>
          <ServicePicker
            onPick={(line) => {
              if (line.serviceId && !watched.some((s) => s.serviceId === line.serviceId)) services.append({ serviceId: line.serviceId, name: line.name, quantity: "1" });
            }}
          />
          {errors.services?.root?.message && <p className="text-label font-medium text-critical">{errors.services.root.message}</p>}
          {services.fields.length === 0 && <p className="text-ink-muted">No services yet. Choose one above to include it.</p>}
          {services.fields.map((field, index) => (
            <div key={field.id} className="grid items-end gap-3 rounded-md border border-border bg-ground p-3 sm:grid-cols-[1fr_8rem_auto]">
              <span className="self-center font-medium">{watched[index]?.name ?? field.name}</span>
              <Field label="Quantity" htmlFor={`pkg-s-${index}`} error={errors.services?.[index]?.quantity?.message}>
                <Input id={`pkg-s-${index}`} inputMode="numeric" className="font-mono" invalid={!!errors.services?.[index]?.quantity} {...register(`services.${index}.quantity`)} />
              </Field>
              <Button variant="ghost" size="sm" onClick={() => services.remove(index)} aria-label={`Remove ${watched[index]?.name ?? field.name}`}>
                <Trash2 size={16} aria-hidden /> Remove
              </Button>
            </div>
          ))}
        </fieldset>
        <Field label="Not included (optional)" htmlFor="pkg-excl" hint="Printed for staff, e.g. blood, implants, extra days">
          <Textarea id="pkg-excl" rows={2} {...register("exclusions")} />
        </Field>
        {editing && (
          <Controller
            control={control}
            name="isActive"
            render={({ field }) => (
              <Checkbox id="pkg-active" label="In use" description="Switched off, it can no longer be applied to bills." checked={field.value} onChange={(e) => field.onChange(e.target.checked)} />
            )}
          />
        )}
      </form>
    </Dialog>
  );
}

// The package master: fixed-price surgeries and bundles.
export function PackagesPage() {
  const { hospital } = useSessionInfo();
  const canManage = usePermission("billing.packages.manage");
  const list = useListState();
  const packages = usePackages({ ...list.query, search: list.debouncedSearch || undefined });
  // undefined: dialog closed; null: adding; a package: editing.
  const [editing, setEditing] = useState<BillingPackage | null | undefined>(undefined);

  const columns: Column<BillingPackage>[] = [
    {
      key: "name",
      header: "Package",
      cell: (p) => (
        <span className="flex flex-col">
          <span className="font-medium">{p.name}</span>
          <span className="font-mono text-caption text-ink-muted">{p.code}</span>
        </span>
      ),
    },
    {
      key: "services",
      header: "Includes",
      cell: (p) => (p.services.length === 0 ? <span className="text-ink-muted">No services</span> : p.services.map((s) => `${s.name} × ${s.quantity}`).join(", ")),
    },
    { key: "validity", header: "Valid for", cell: (p) => <span className="font-mono">{p.validityDays} days</span> },
    {
      key: "price",
      header: "Price",
      numeric: true,
      cell: (p) => (
        <span className="font-mono">
          {formatMoney(p.priceMinor, hospital.currency)}
          {p.taxRateBasisPoints > 0 && <span className="font-sans text-caption text-ink-muted"> + {formatRate(p.taxRateBasisPoints)}</span>}
        </span>
      ),
    },
    { key: "status", header: "Status", cell: (p) => <StatusPill tone={p.isActive ? "success" : "neutral"}>{p.isActive ? "In use" : "Switched off"}</StatusPill> },
  ];

  return (
    <>
      <PageHeader
        title="Packages"
        description="Fixed-price surgeries and bundles. Applied to a draft bill, included services go in at zero."
        actions={
          canManage && (
            <Button onClick={() => setEditing(null)}>
              <Plus size={18} aria-hidden /> Add package
            </Button>
          )
        }
      />
      <DataTable
        caption="Packages"
        columns={columns}
        rows={packages.data?.data}
        rowKey={(p) => p.id}
        loading={packages.isPending}
        busy={packages.isPlaceholderData}
        error={packages.error?.message}
        emptyMessage={list.debouncedSearch ? "No package matches." : "No packages yet."}
        toolbar={<SearchInput label="Search packages" placeholder="Name or code" value={list.search} onChange={list.setSearch} />}
        actions={
          canManage
            ? (p) => (
                <Button size="sm" variant="ghost" onClick={() => setEditing(p)}>
                  Edit
                </Button>
              )
            : undefined
        }
        pagination={packages.data && { ...packages.data.meta, onPageChange: list.setPage }}
      />
      {editing !== undefined && <PackageDialog key={editing?.id ?? "new"} pkg={editing} onClose={() => setEditing(undefined)} />}
    </>
  );
}

// On a draft bill: the package on it (with Remove), or a choice of package to apply.
export function BillPackageControl({ bill }: { bill: BillDetail }) {
  const { hospital } = useSessionInfo();
  const apply = useApplyPackage(bill.id);
  const remove = useRemovePackage(bill.id);
  const [search, setSearch] = useState("");
  const packages = usePackages({ page: 1, pageSize: 8, search: search.trim() || undefined, active: "true" }, !bill.package);
  const error = apply.error ?? remove.error;

  return (
    <section aria-label="Package" className="flex flex-col gap-2 rounded-md border border-border bg-ground p-3">
      {error && (
        <Alert tone="critical" title="Package not changed">
          {error.message}
        </Alert>
      )}
      {bill.package ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p>
            <span className="font-medium">Package: {bill.package.name}</span>
            <span className="text-label text-ink-muted"> · included services are charged at zero{bill.package.validUntil ? ` until ${formatDate(bill.package.validUntil, hospital.timezone)}` : ""}</span>
          </p>
          <Button variant="secondary" size="sm" disabled={remove.isPending} onClick={() => remove.mutate(bill.version, { onSuccess: () => toast("Package removed") })}>
            Remove package
          </Button>
        </div>
      ) : (
        <>
          <SearchInput label="Apply a package" placeholder="Package name or code" value={search} onChange={setSearch} />
          {search.trim() && (
            <ul aria-label="Packages found" className="flex flex-col divide-y divide-border rounded-sm border border-border bg-surface">
              {packages.data?.data.length === 0 && <li className="px-3 py-2 text-ink-muted">No package matches.</li>}
              {packages.data?.data.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span>
                    <span className="font-medium">{p.name}</span> <span className="font-mono text-caption text-ink-muted">{p.code}</span>
                  </span>
                  <span className="flex items-center gap-3">
                    <span className="font-mono text-label">{formatMoney(p.priceMinor, hospital.currency)}</span>
                    <Button
                      size="sm"
                      disabled={apply.isPending}
                      onClick={() =>
                        apply.mutate(
                          { packageId: p.id, version: bill.version },
                          {
                            onSuccess: () => {
                              setSearch("");
                              toast(`Applied ${p.name}`);
                            },
                          },
                        )
                      }
                    >
                      Apply {p.name}
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
