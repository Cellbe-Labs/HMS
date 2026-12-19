"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { DataTable, type Column } from "@/shared/components/data-table";
import { Dialog } from "@/shared/components/dialog";
import { Checkbox, Field, Input, Select } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { SearchInput } from "@/shared/components/search-input";
import { StatusPill } from "@/shared/components/status-pill";
import { useListState } from "@/shared/hooks/use-list-state";
import { usePermission } from "@/shared/hooks/use-permission";
import { applyApiErrors } from "@/shared/lib/forms";
import { formatMoney, formatRate, minorToInput } from "@/shared/lib/format";
import { toast } from "@/shared/lib/toast";
import { usePantryItems, useSavePantryItem } from "../hooks/use-pantry";
import { pantryItemSchema, pantryItemToBody, type PantryItemFormInput, type PantryItemFormValues } from "../schemas/pantry-schemas";
import { PANTRY_CATEGORIES, PANTRY_CATEGORY_LABELS, PANTRY_DIET_TAGS, PANTRY_TAG_LABELS, type PantryCategory, type PantryItem } from "../types";

export function PantryItemDialog({ existing, onClose }: { existing: PantryItem | null; onClose: () => void }) {
  const save = useSavePantryItem(existing);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<PantryItemFormInput, unknown, PantryItemFormValues>({
    resolver: zodResolver(pantryItemSchema),
    defaultValues: {
      code: existing?.code ?? "",
      name: existing?.name ?? "",
      category: existing?.category ?? "FOOD",
      price: existing ? minorToInput(existing.priceMinor) : "",
      taxName: existing?.taxName ?? "",
      taxRate: existing && existing.taxRateBasisPoints > 0 ? String(existing.taxRateBasisPoints / 100) : "",
      isVeg: existing?.isVeg ?? true,
      dietTags: existing?.dietTags ?? [],
      isAvailable: existing?.isAvailable ?? true,
    },
  });
  const submit = handleSubmit((values) => {
    setFormError(null);
    save.mutate(pantryItemToBody(values, existing?.serviceId ?? null), {
      onSuccess: (i) => {
        toast(`Pantry item ${i.name} saved`);
        onClose();
      },
      onError: (error) => setFormError(applyApiErrors(error, setError, ["code", "name", "taxName"])),
    });
  });
  return (
    <Dialog
      open
      onClose={onClose}
      title={existing ? `Edit ${existing.name}` : "Add pantry item"}
      description="A changed price applies to new orders only."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="pantry-item-form" disabled={save.isPending}>
            Save item
          </Button>
        </>
      }
    >
      <form id="pantry-item-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        {formError && (
          <Alert tone="warning" title="Item not saved">
            {formError}
          </Alert>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Code" htmlFor="pantry-code" required error={errors.code?.message}>
            <Input id="pantry-code" className="font-mono uppercase" autoComplete="off" invalid={!!errors.code} {...register("code")} />
          </Field>
          <Field label="Category" htmlFor="pantry-category">
            <Select id="pantry-category" {...register("category")}>
              {PANTRY_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {PANTRY_CATEGORY_LABELS[c]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Name" htmlFor="pantry-name" required error={errors.name?.message}>
          <Input id="pantry-name" autoComplete="off" invalid={!!errors.name} {...register("name")} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Price in rupees" htmlFor="pantry-price" required error={errors.price?.message}>
            <Input id="pantry-price" inputMode="decimal" className="font-mono" invalid={!!errors.price} {...register("price")} />
          </Field>
          <Field label="Tax name (optional)" htmlFor="pantry-tax-name" error={errors.taxName?.message}>
            <Input id="pantry-tax-name" placeholder="GST 5%" invalid={!!errors.taxName} {...register("taxName")} />
          </Field>
          <Field label="Tax rate %" htmlFor="pantry-tax-rate" error={errors.taxRate?.message}>
            <Input id="pantry-tax-rate" inputMode="decimal" className="font-mono" invalid={!!errors.taxRate} {...register("taxRate")} />
          </Field>
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-label font-medium">Suits diets</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {PANTRY_DIET_TAGS.map((t) => (
              <Checkbox key={t} id={`pantry-tag-${t}`} label={PANTRY_TAG_LABELS[t]} value={t} {...register("dietTags")} />
            ))}
          </div>
        </fieldset>
        <Checkbox id="pantry-veg" label="Vegetarian" {...register("isVeg")} />
        {existing && <Checkbox id="pantry-available" label="Available" description="Unavailable items cannot be ordered" {...register("isAvailable")} />}
      </form>
    </Dialog>
  );
}

export function PantryMenuPage() {
  const canManage = usePermission("diet.pantry.manage");
  const list = useListState({ filters: { category: "" } });
  const items = usePantryItems({ ...list.query, category: (list.filters.category || undefined) as PantryCategory | undefined, includeUnavailable: "true" });
  const [editing, setEditing] = useState<PantryItem | "new" | null>(null);

  const columns: Column<PantryItem>[] = [
    { key: "code", header: "Code", sortKey: "code", cell: (i) => <span className="font-mono">{i.code}</span> },
    {
      key: "name",
      header: "Item",
      sortKey: "name",
      cell: (i) => (
        <span className="flex flex-col">
          <span className="font-medium">{i.name}</span>
          <span className="text-caption text-ink-muted">
            {[i.isVeg ? "Veg" : "Non-veg", ...i.dietTags.map((t) => PANTRY_TAG_LABELS[t])].join(", ")}
          </span>
        </span>
      ),
    },
    { key: "category", header: "Category", sortKey: "category", cell: (i) => PANTRY_CATEGORY_LABELS[i.category] },
    { key: "price", header: "Price", sortKey: "priceMinor", numeric: true, cell: (i) => <span className="font-mono">{formatMoney(i.priceMinor)}</span> },
    { key: "tax", header: "Tax", cell: (i) => (i.taxName ? `${i.taxName} (${formatRate(i.taxRateBasisPoints)})` : "No tax") },
    { key: "status", header: "Status", cell: (i) => (i.isAvailable ? <StatusPill tone="success">Available</StatusPill> : <StatusPill tone="neutral">Unavailable</StatusPill>) },
  ];

  return (
    <>
      <PageHeader
        title="Pantry menu"
        description="Food, drinks, attendant meals and toiletries that wards can order to a patient's bed."
        actions={
          canManage && (
            <Button onClick={() => setEditing("new")}>
              <Plus size={18} aria-hidden /> Add pantry item
            </Button>
          )
        }
      />
      <DataTable
        caption="Pantry menu"
        columns={columns}
        rows={items.data?.data}
        rowKey={(i) => i.id}
        loading={items.isPending}
        busy={items.isPlaceholderData}
        error={items.error?.message}
        emptyMessage="No pantry items yet. Add tea, coffee, snacks, water and attendant meals."
        sort={list.sort}
        onSortChange={list.setSort}
        toolbar={
          <div className="flex flex-wrap items-end gap-3">
            <SearchInput label="Find an item" placeholder="Code or name" value={list.search} onChange={list.setSearch} />
            <Field label="Category" htmlFor="pantry-filter-category">
              <Select id="pantry-filter-category" value={list.filters.category} onChange={(e) => list.setFilter("category", e.target.value)}>
                <option value="">All</option>
                {PANTRY_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {PANTRY_CATEGORY_LABELS[c]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        }
        actions={(i) =>
          canManage ? (
            <Button size="sm" variant="secondary" onClick={() => setEditing(i)}>
              <Pencil size={16} aria-hidden /> Edit
            </Button>
          ) : null
        }
        pagination={items.data && { ...items.data.meta, onPageChange: list.setPage }}
      />
      {editing && <PantryItemDialog existing={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}
