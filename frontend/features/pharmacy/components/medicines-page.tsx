"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { History, Plus } from "lucide-react";
import { useState } from "react";
import { useForm, type UseFormSetError } from "react-hook-form";
import { Alert } from "@/shared/components/alert";
import Link from "next/link";
import { Button, buttonClass } from "@/shared/components/button";
import { DataTable, type Column } from "@/shared/components/data-table";
import { Dialog } from "@/shared/components/dialog";
import { Checkbox, Field, Input, Select } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { SearchInput } from "@/shared/components/search-input";
import { SkeletonList } from "@/shared/components/skeleton";
import { StatusPill } from "@/shared/components/status-pill";
import { useListState } from "@/shared/hooks/use-list-state";
import { usePermission } from "@/shared/hooks/use-permission";
import { applyApiErrors } from "@/shared/lib/forms";
import { formatDateTime, formatMoney, minorToInput, parseMoneyToMinor } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { useCreateMedicine, useMedicine, useMedicines, useUpdateMedicine } from "../hooks/use-pharmacy";
import { isBarcodeInUse } from "../api/pricing-api";
import { usePriceHistory } from "../hooks/use-pricing";
import { medicineFormToBody, medicineSchema, priceChangeNeedsReason, type MedicineFormInput, type MedicineValues } from "../schemas/pharmacy-schemas";
import type { PharmacyMedicineDetail, PharmacyMedicineSummary } from "../types";

const FIELDS = ["code", "name", "genericName", "category", "form", "strength", "unit", "priceMinor", "taxPercent", "hsnCode", "reorderLevel", "maxLevel", "leadTimeDays", "schedule", "manufacturer", "brandName", "composition", "unitsPerPack", "packLabel", "barcode", "rackLocation", "storageCondition", "drugClass", "vedClass", "changeReason"] as const;

const STORAGE_LABELS: Record<string, string> = { ROOM: "Room temperature", COLD_CHAIN_2_8C: "Cold chain, 2 to 8 °C", FREEZER: "Freezer", PROTECT_FROM_LIGHT: "Protect from light" };
const FIELD_NAMES: Record<string, string> = { priceMinor: "Price", taxPercent: "GST rate", hsnCode: "HSN code" };

// The medicine's price, GST and HSN changes, newest first. Nothing is fetched until it is opened.
function PriceHistory({ medicineId }: { medicineId: string }) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const history = usePriceHistory(medicineId, { page, pageSize: 5 }, open);
  const { hospital } = useSessionInfo();
  const show = (field: string, v: string | null) => (v === null ? "none" : field === "priceMinor" ? formatMoney(Number(v), hospital.currency) : field === "taxPercent" ? `${v}%` : v);
  return (
    <div className="sm:col-span-2">
      <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <History size={16} aria-hidden /> {open ? "Hide price history" : "Show price history"}
      </Button>
      {open &&
        (history.isError ? (
          <Alert tone="critical" title="History could not load">
            {history.error.message}
          </Alert>
        ) : history.isPending ? (
          <SkeletonList rows={3} label="Loading the price history" />
        ) : history.data.data.length === 0 ? (
          <p className="mt-2 text-caption text-ink-muted">No price, GST or HSN change recorded yet.</p>
        ) : (
          <div className="mt-2">
            <ul className="divide-y divide-border rounded-md border border-border text-caption" aria-label="Price history">
              {history.data.data.map((c) => (
                <li key={c.id} className="flex flex-col gap-0.5 p-2">
                  <span>
                    <span className="font-semibold">{FIELD_NAMES[c.field] ?? c.field}</span>:{" "}
                    <span className="font-mono">{show(c.field, c.oldValue)}</span> to <span className="font-mono">{show(c.field, c.newValue)}</span>
                  </span>
                  <span className="text-ink-muted">
                    {formatDateTime(c.changedAt, hospital.timezone)}
                    {c.changedByName && ` · ${c.changedByName}`}
                    {c.reason && ` · ${c.reason}`}
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-2 flex items-center justify-end gap-2">
              <Button variant="ghost" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                Newer changes
              </Button>
              <Button variant="ghost" size="sm" disabled={page * 5 >= history.data.meta.total} onClick={() => setPage((p) => p + 1)}>
                Older changes
              </Button>
            </div>
          </div>
        ))}
    </div>
  );
}

function MedicineForm({ medicine, onClose }: { medicine: PharmacyMedicineDetail | null; onClose: () => void }) {
  const create = useCreateMedicine();
  const update = useUpdateMedicine();
  const saving = create.isPending || update.isPending;
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    watch,
    formState: { errors },
  } = useForm<MedicineFormInput, unknown, MedicineValues>({
    resolver: zodResolver(medicineSchema),
    defaultValues: {
      code: medicine?.code ?? "",
      name: medicine?.name ?? "",
      genericName: medicine?.genericName ?? "",
      category: medicine?.category ?? "",
      form: medicine?.form ?? "",
      strength: medicine?.strength ?? "",
      unit: medicine?.unit ?? "strip",
      price: medicine ? minorToInput(medicine.priceMinor) : "",
      taxPercent: String(medicine?.taxPercent ?? 5),
      hsnCode: medicine?.hsnCode ?? "",
      reorderLevel: String(medicine?.reorderLevel ?? 0),
      maxLevel: medicine?.maxLevel == null ? "" : String(medicine.maxLevel),
      leadTimeDays: medicine?.leadTimeDays == null ? "" : String(medicine.leadTimeDays),
      schedule: medicine?.schedule ?? "",
      manufacturer: medicine?.manufacturer ?? "",
      brandName: medicine?.brandName ?? "",
      composition: medicine?.composition ?? "",
      unitsPerPack: medicine?.unitsPerPack == null ? "" : String(medicine.unitsPerPack),
      packLabel: medicine?.packLabel ?? "",
      barcode: medicine?.barcode ?? "",
      rackLocation: medicine?.rackLocation ?? "",
      storageCondition: medicine?.storageCondition ?? "",
      drugClass: medicine?.drugClass ?? "",
      inFormulary: medicine?.inFormulary ?? true,
      vedClass: medicine?.vedClass ?? "",
      changeReason: "",
    },
  });

  // Changing the price, GST rate or HSN code asks why, for the price history.
  const [priceText, taxText, hsnText] = watch(["price", "taxPercent", "hsnCode"]);
  const priceNow = parseMoneyToMinor(priceText ?? "");
  const taxNow = /^\d+$/.test((taxText ?? "").trim()) ? Number(taxText) : null;
  const needsReason =
    medicine !== null &&
    priceNow !== null &&
    taxNow !== null &&
    priceChangeNeedsReason(
      { priceMinor: medicine.priceMinor, taxPercent: medicine.taxPercent, hsnCode: medicine.hsnCode },
      { priceMinor: priceNow, taxPercent: taxNow, hsnCode: (hsnText ?? "").trim() || null },
    );

  // The API names the price priceMinor; the form calls it price.
  const setApiError: UseFormSetError<MedicineFormInput & { priceMinor?: string }> = (name, error, options) =>
    setError(name === "priceMinor" ? "price" : name, error, options);

  const onSubmit = handleSubmit((values) => {
    setFormError(null);
    const { changeReason, ...body } = medicineFormToBody(values);
    if (medicine && priceChangeNeedsReason({ priceMinor: medicine.priceMinor, taxPercent: medicine.taxPercent, hsnCode: medicine.hsnCode }, body) && !changeReason) {
      setError("changeReason", { message: "Say why the price, GST rate or HSN code changes" });
      return;
    }
    const done = {
      onSuccess: () => {
        toast(medicine ? "Medicine saved" : "Medicine added");
        onClose();
      },
      onError: (error: unknown) => {
        if (isBarcodeInUse(error)) {
          setError("barcode", { message: "Another medicine already has this barcode." });
          return;
        }
        setFormError(applyApiErrors(error, setApiError, FIELDS));
      },
    };
    if (medicine) {
      // The code is fixed once added; everything else can change.
      const { code: _code, ...rest } = body;
      update.mutate({ id: medicine.id, body: { ...rest, changeReason: changeReason ?? null, version: medicine.version } }, done);
    } else {
      create.mutate(body, done);
    }
  });

  return (
    <form id="medicine-form" onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
      {formError && (
        <div className="sm:col-span-2">
          <Alert tone="critical" title="Not saved">
            {formError}
          </Alert>
        </div>
      )}
      <Field label="Name" htmlFor="med-name" required error={errors.name?.message} className="sm:col-span-2">
        <Input id="med-name" invalid={!!errors.name} {...register("name")} />
      </Field>
      <Field label="Code" htmlFor="med-code" required error={errors.code?.message} hint={medicine ? "The code cannot change." : undefined}>
        <Input id="med-code" className="font-mono uppercase" disabled={Boolean(medicine)} invalid={!!errors.code} {...register("code")} />
      </Field>
      <Field label="Generic name" htmlFor="med-generic" error={errors.genericName?.message} hint="Used for the allergy check.">
        <Input id="med-generic" invalid={!!errors.genericName} {...register("genericName")} />
      </Field>
      <Field label="Form" htmlFor="med-form" required error={errors.form?.message}>
        <Input id="med-form" placeholder="Tablet" invalid={!!errors.form} {...register("form")} />
      </Field>
      <Field label="Strength" htmlFor="med-strength" error={errors.strength?.message}>
        <Input id="med-strength" placeholder="500 mg" invalid={!!errors.strength} {...register("strength")} />
      </Field>
      <Field label="Category" htmlFor="med-category" error={errors.category?.message}>
        <Input id="med-category" placeholder="Analgesic" invalid={!!errors.category} {...register("category")} />
      </Field>
      <Field label="Sold by" htmlFor="med-unit" required error={errors.unit?.message}>
        <Input id="med-unit" invalid={!!errors.unit} {...register("unit")} />
      </Field>
      <Field label="Price (₹)" htmlFor="med-price" required hint="Per unit, before GST. New sales only." error={errors.price?.message}>
        <Input id="med-price" inputMode="decimal" className="font-mono" invalid={!!errors.price} {...register("price")} />
      </Field>
      <Field label="GST (%)" htmlFor="med-tax" required error={errors.taxPercent?.message}>
        <Input id="med-tax" inputMode="numeric" className="font-mono" invalid={!!errors.taxPercent} {...register("taxPercent")} />
      </Field>
      <Field label="HSN code" htmlFor="med-hsn" hint="4 to 8 digits, printed on GST invoices. New sales only." error={errors.hsnCode?.message}>
        <Input id="med-hsn" inputMode="numeric" className="font-mono" placeholder="3004" invalid={!!errors.hsnCode} {...register("hsnCode")} />
      </Field>
      <Field label="Reorder at" htmlFor="med-reorder" required hint="Flagged as low stock at or below this." error={errors.reorderLevel?.message}>
        <Input id="med-reorder" inputMode="numeric" className="font-mono" invalid={!!errors.reorderLevel} {...register("reorderLevel")} />
      </Field>
      <Field label="Fill up to" htmlFor="med-max" hint="Reorder suggestions order up to this. Blank: twice the reorder level." error={errors.maxLevel?.message}>
        <Input id="med-max" inputMode="numeric" className="font-mono" invalid={!!errors.maxLevel} {...register("maxLevel")} />
      </Field>
      <Field label="Delivery takes (days)" htmlFor="med-lead" error={errors.leadTimeDays?.message}>
        <Input id="med-lead" inputMode="numeric" className="font-mono" invalid={!!errors.leadTimeDays} {...register("leadTimeDays")} />
      </Field>
      <Field label="Controlled drug schedule" htmlFor="med-schedule" hint="Scheduled medicines are written to the controlled-drug register." error={errors.schedule?.message}>
        <Select id="med-schedule" invalid={!!errors.schedule} {...register("schedule")}>
          <option value="">Not controlled</option>
          <option value="H">Schedule H</option>
          <option value="H1">Schedule H1</option>
          <option value="X">Schedule X</option>
          <option value="NDPS">NDPS</option>
        </Select>
      </Field>
      {needsReason && (
        <Field label="Why is it changing?" htmlFor="med-reason" required hint="Kept in the price history." error={errors.changeReason?.message} className="sm:col-span-2">
          <Input id="med-reason" invalid={!!errors.changeReason} placeholder="New supplier rate" {...register("changeReason")} />
        </Field>
      )}
      <fieldset className="grid gap-4 border-t border-border pt-4 sm:col-span-2 sm:grid-cols-2">
        <legend className="pr-2 text-caption font-semibold text-ink-muted">Drug master</legend>
        <Field label="Manufacturer" htmlFor="med-maker" error={errors.manufacturer?.message}>
          <Input id="med-maker" invalid={!!errors.manufacturer} {...register("manufacturer")} />
        </Field>
        <Field label="Brand name" htmlFor="med-brand" error={errors.brandName?.message}>
          <Input id="med-brand" invalid={!!errors.brandName} {...register("brandName")} />
        </Field>
        <Field label="Composition" htmlFor="med-composition" hint="Salts and strengths as on the pack." error={errors.composition?.message} className="sm:col-span-2">
          <Input id="med-composition" invalid={!!errors.composition} {...register("composition")} />
        </Field>
        <Field label="Units in a pack" htmlFor="med-units" hint="A strip of 10 is 10." error={errors.unitsPerPack?.message}>
          <Input id="med-units" inputMode="numeric" className="font-mono" invalid={!!errors.unitsPerPack} {...register("unitsPerPack")} />
        </Field>
        <Field label="Pack label" htmlFor="med-pack" error={errors.packLabel?.message}>
          <Input id="med-pack" placeholder="Strip of 10" invalid={!!errors.packLabel} {...register("packLabel")} />
        </Field>
        <Field label="Barcode" htmlFor="med-barcode" hint="EAN or the code on the pack. Scanned at the counter." error={errors.barcode?.message}>
          <Input id="med-barcode" className="font-mono" autoComplete="off" invalid={!!errors.barcode} {...register("barcode")} />
        </Field>
        <Field label="Rack" htmlFor="med-rack" error={errors.rackLocation?.message}>
          <Input id="med-rack" className="font-mono" invalid={!!errors.rackLocation} {...register("rackLocation")} />
        </Field>
        <Field label="Storage" htmlFor="med-storage" error={errors.storageCondition?.message}>
          <Select id="med-storage" invalid={!!errors.storageCondition} {...register("storageCondition")}>
            <option value="">Not set</option>
            {Object.entries(STORAGE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Drug class" htmlFor="med-class" error={errors.drugClass?.message}>
          <Input id="med-class" placeholder="Antibiotic" invalid={!!errors.drugClass} {...register("drugClass")} />
        </Field>
        <Field label="VED class" htmlFor="med-ved" hint="Vital, essential or desirable." error={errors.vedClass?.message}>
          <Select id="med-ved" invalid={!!errors.vedClass} {...register("vedClass")}>
            <option value="">Not set</option>
            <option value="V">Vital</option>
            <option value="E">Essential</option>
            <option value="D">Desirable</option>
          </Select>
        </Field>
        <div className="self-end">
          <Checkbox id="med-formulary" label="In the hospital formulary" {...register("inFormulary")} />
        </div>
      </fieldset>
      {medicine && <PriceHistory medicineId={medicine.id} />}
      <div className="flex justify-end gap-2 sm:col-span-2">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          {saving ? "Saving…" : medicine ? "Save changes" : "Add medicine"}
        </Button>
      </div>
    </form>
  );
}

// Editing needs the medicine's version, which only the detail carries.
function MedicineDialog({ medicineId, open, onClose }: { medicineId: string | null; open: boolean; onClose: () => void }) {
  const detail = useMedicine(medicineId ?? undefined);
  const editing = Boolean(medicineId);
  return (
    <Dialog open={open} onClose={onClose} title={editing ? `Edit ${detail.data?.name ?? "medicine"}` : "Add medicine"} description={editing ? "A new price applies to new sales only." : undefined}>
      {!editing ? (
        <MedicineForm medicine={null} onClose={onClose} />
      ) : detail.isError ? (
        <Alert tone="critical" title="Medicine could not load">
          {detail.error.message}
        </Alert>
      ) : detail.data ? (
        // Keyed by version too: a fresher copy (someone else saved it) resets the form to it.
        <MedicineForm key={`${detail.data.id}:${detail.data.version}`} medicine={detail.data} onClose={onClose} />
      ) : (
        <SkeletonList rows={4} label="Loading the medicine" />
      )}
    </Dialog>
  );
}

export function MedicinesPage() {
  const { hospital } = useSessionInfo();
  const canManage = usePermission("pharmacy.medicines.manage");
  const list = useListState({ filters: { show: "active" } });
  const show = list.filters.show;
  const medicines = useMedicines({
    page: list.query.page,
    pageSize: list.query.pageSize,
    search: list.query.search,
    isActive: show === "active" ? true : show === "inactive" ? false : undefined,
    lowStock: show === "low" ? true : undefined,
  });
  // undefined: closed; null: adding; an id: editing.
  const [editing, setEditing] = useState<string | null | undefined>(undefined);

  const columns: Column<PharmacyMedicineSummary>[] = [
    {
      key: "name",
      header: "Medicine",
      cell: (m) => (
        <div>
          <div className="font-semibold">{m.name}</div>
          <div className="text-caption text-ink-muted">
            <span className="font-mono">{m.code}</span>
            {m.genericName && <> · {m.genericName}</>}
          </div>
        </div>
      ),
    },
    { key: "form", header: "Form", cell: (m) => [m.form, m.strength].filter(Boolean).join(" ") },
    {
      key: "price",
      header: "Price",
      numeric: true,
      cell: (m) => (
        <span className="font-mono whitespace-nowrap">
          {formatMoney(m.priceMinor, hospital.currency)} / {m.unit}
        </span>
      ),
    },
    { key: "gst", header: "GST", numeric: true, cell: (m) => `${m.taxPercent}%` },
    { key: "stock", header: "In stock", numeric: true, cell: (m) => m.quantityOnHand },
    {
      key: "status",
      header: "Status",
      cell: (m) =>
        !m.isActive ? (
          <StatusPill tone="neutral">Inactive</StatusPill>
        ) : m.quantityOnHand <= 0 ? (
          <StatusPill tone="critical">Out of stock</StatusPill>
        ) : m.quantityOnHand <= m.reorderLevel ? (
          <StatusPill tone="warning">Low stock</StatusPill>
        ) : (
          <StatusPill tone="success">In stock</StatusPill>
        ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Medicines"
        description="The medicine list: what pharmacy sells, its price and GST"
        actions={
          canManage && (
            <div className="flex gap-2">
              <Link href="/pharmacy/medicines/import" className={buttonClass("secondary")}>
                Import medicines
              </Link>
              <Button onClick={() => setEditing(null)}>
                <Plus size={18} aria-hidden /> Add medicine
              </Button>
            </div>
          )
        }
      />
      <DataTable
        caption="Medicines"
        columns={columns}
        rows={medicines.data?.data}
        rowKey={(m) => m.id}
        loading={medicines.isPending}
        busy={medicines.isPlaceholderData}
        error={medicines.error?.message}
        pagination={medicines.data && { ...medicines.data.meta, onPageChange: list.setPage }}
        emptyMessage={list.debouncedSearch || show !== "active" ? "No medicine matches." : "No medicines yet. Add the medicines pharmacy sells."}
        actions={
          canManage
            ? (m) => (
                <div className="flex justify-end gap-1">
                  <Button variant="ghost" size="sm" onClick={() => setEditing(m.id)}>
                    Edit
                  </Button>
                </div>
              )
            : undefined
        }
        toolbar={
          <>
            <SearchInput label="Search medicines" placeholder="Name, generic name or code" value={list.search} onChange={list.setSearch} />
            <Select aria-label="Which medicines" className="max-w-48" value={show} onChange={(e) => list.setFilter("show", e.target.value)}>
              <option value="active">Active</option>
              <option value="low">Low stock</option>
              <option value="inactive">Inactive</option>
              <option value="">All medicines</option>
            </Select>
          </>
        }
      />
      <MedicineDialog medicineId={editing ?? null} open={editing !== undefined} onClose={() => setEditing(undefined)} />
    </>
  );
}
