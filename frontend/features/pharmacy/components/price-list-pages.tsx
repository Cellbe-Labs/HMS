"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Alert } from "@/shared/components/alert";
import { Button, buttonClass } from "@/shared/components/button";
import { DataTable, type Column } from "@/shared/components/data-table";
import { ConfirmDialog } from "@/shared/components/confirm-dialog";
import { Dialog } from "@/shared/components/dialog";
import { Checkbox, Field, Input, Select } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { SearchInput } from "@/shared/components/search-input";
import { PageSkeleton } from "@/shared/components/skeleton";
import { StatusPill } from "@/shared/components/status-pill";
import { useListState } from "@/shared/hooks/use-list-state";
import { usePermission } from "@/shared/hooks/use-permission";
import { formatMoney, minorToInput } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { formErrorOf } from "../api/pharmacy-api";
import {
  useCreatePriceList,
  useDeletePriceList,
  usePriceList,
  usePriceListItems,
  usePriceLists,
  useRemovePriceListItem,
  useSetPriceListItem,
  useUpdatePriceList,
} from "../hooks/use-pricing";
import {
  PRICE_LIST_KINDS,
  priceListFormToBody,
  priceListItemSchema,
  priceListItemToBody,
  priceListSchema,
  type PriceListFormInput,
  type PriceListItemFormInput,
  type PriceListValues,
} from "../schemas/pricing-schemas";
import type { PharmacyPriceList, PharmacyPriceListItem } from "../types";
import { MedicinePicker } from "./pickers";

const kindLabel = (kind: string) => PRICE_LIST_KINDS.find((k) => k.value === kind)?.label ?? kind;

function PriceListForm({ list, onClose }: { list: PharmacyPriceList | null; onClose: () => void }) {
  const create = useCreatePriceList();
  const update = useUpdatePriceList();
  const [formError, setFormError] = useState<{ title: string; message: string } | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<PriceListFormInput, unknown, PriceListValues>({
    resolver: zodResolver(priceListSchema),
    defaultValues: { name: list?.name ?? "", kind: list?.kind ?? "GENERAL", discountPercent: String(list?.discountPercent ?? 0), isActive: list?.isActive ?? true },
  });
  const onSubmit = handleSubmit((values) => {
    setFormError(null);
    const body = priceListFormToBody(values);
    const done = {
      onSuccess: () => {
        toast(list ? "Price list saved" : "Price list added");
        onClose();
      },
      onError: (error: unknown) => setFormError(formErrorOf(error, setError, ["name", "kind", "discountPercent"])),
    };
    if (list) update.mutate({ id: list.id, body: { ...body, version: list.version } }, done);
    else create.mutate(body, done);
  });
  return (
    <form id="price-list-form" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {formError && (
        <Alert tone="critical" title={formError.title}>
          {formError.message}
        </Alert>
      )}
      <Field label="Name" htmlFor="pl-name" required error={errors.name?.message}>
        <Input id="pl-name" invalid={!!errors.name} {...register("name")} />
      </Field>
      <Field label="For" htmlFor="pl-kind" error={errors.kind?.message}>
        <Select id="pl-kind" {...register("kind")}>
          {PRICE_LIST_KINDS.map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Percent off the general price (%)" htmlFor="pl-discount" hint="For medicines with no price or percentage of their own on this list." error={errors.discountPercent?.message}>
        <Input id="pl-discount" inputMode="numeric" className="w-28 font-mono" invalid={!!errors.discountPercent} {...register("discountPercent")} />
      </Field>
      <Checkbox id="pl-active" label="In use" description="Only lists in use can be chosen on a sale." {...register("isActive")} />
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={create.isPending || update.isPending}>
          {create.isPending || update.isPending ? "Saving…" : list ? "Save price list" : "Add price list"}
        </Button>
      </div>
    </form>
  );
}

// Price lists: the general price, staff, insurance or corporate rates a sale can be priced from.
export function PriceListsPage() {
  const canManage = usePermission("pharmacy.pricing.manage");
  const list = useListState({ filters: { show: "" } });
  const lists = usePriceLists({ page: list.query.page, pageSize: list.query.pageSize, search: list.query.search, isActive: list.filters.show === "" ? undefined : list.filters.show === "active" });
  // undefined: closed; null: adding; a list: editing.
  const [editing, setEditing] = useState<PharmacyPriceList | null | undefined>(undefined);
  const [removing, setRemoving] = useState<PharmacyPriceList | null>(null);
  const remove = useDeletePriceList();

  const columns: Column<PharmacyPriceList>[] = [
    { key: "name", header: "Price list", cell: (l) => <Link href={`/pharmacy/price-lists/${l.id}`} className="font-semibold text-primary underline-offset-2 hover:underline">{l.name}</Link> },
    { key: "kind", header: "For", cell: (l) => kindLabel(l.kind) },
    { key: "discount", header: "Off general price", numeric: true, cell: (l) => `${l.discountPercent}%` },
    { key: "items", header: "Own prices", numeric: true, cell: (l) => l.itemCount },
    { key: "status", header: "Status", cell: (l) => <StatusPill tone={l.isActive ? "success" : "neutral"}>{l.isActive ? "In use" : "Not in use"}</StatusPill> },
  ];

  return (
    <>
      <PageHeader
        title="Price lists"
        description="Rates for staff, insurers and companies, chosen on the sale screen"
        actions={
          canManage && (
            <Button onClick={() => setEditing(null)}>
              <Plus size={18} aria-hidden /> Add price list
            </Button>
          )
        }
      />
      <DataTable
        caption="Price lists"
        columns={columns}
        rows={lists.data?.data}
        rowKey={(l) => l.id}
        loading={lists.isPending}
        busy={lists.isPlaceholderData}
        error={lists.error?.message}
        pagination={lists.data && { ...lists.data.meta, onPageChange: list.setPage }}
        emptyMessage={list.debouncedSearch || list.filters.show ? "No price list matches." : "No price lists yet. Sales use the general price."}
        actionsHeader="Actions"
        actions={
          canManage
            ? (l) => (
                <div className="flex justify-end gap-1">
                  <Button variant="ghost" size="sm" onClick={() => setEditing(l)}>
                    Edit
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setRemoving(l)}>
                    Remove
                  </Button>
                </div>
              )
            : undefined
        }
        toolbar={
          <>
            <SearchInput label="Search price lists" placeholder="Name" value={list.search} onChange={list.setSearch} />
            <Select aria-label="Which price lists" className="max-w-48" value={list.filters.show} onChange={(e) => list.setFilter("show", e.target.value)}>
              <option value="">All price lists</option>
              <option value="active">In use</option>
              <option value="inactive">Not in use</option>
            </Select>
          </>
        }
      />
      <Dialog open={editing !== undefined} onClose={() => setEditing(undefined)} title={editing ? `Edit ${editing.name}` : "Add price list"}>
        {editing !== undefined && <PriceListForm key={editing?.id ?? "new"} list={editing} onClose={() => setEditing(undefined)} />}
      </Dialog>
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title={`Remove ${removing?.name ?? "price list"}?`}
        confirmLabel="Remove price list"
        tone="danger"
        pending={remove.isPending}
        error={remove.error?.message}
        onConfirm={() => removing && remove.mutate(removing.id, { onSuccess: () => (toast("Price list removed"), setRemoving(null)) })}
      >
        Old sales keep the name of the list they were priced from.
      </ConfirmDialog>
    </>
  );
}

function ItemForm({ listId, item, onClose }: { listId: string; item: PharmacyPriceListItem | null; onClose: () => void }) {
  const set = useSetPriceListItem(listId);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors },
  } = useForm<PriceListItemFormInput>({
    resolver: zodResolver(priceListItemSchema),
    defaultValues: { medicineId: item?.medicineId ?? "", price: item?.priceMinor == null ? "" : minorToInput(item.priceMinor), discountPercent: item?.discountPercent == null ? "" : String(item.discountPercent) },
  });
  const medicineId = watch("medicineId");
  const onSubmit = handleSubmit((values) => {
    setFormError(null);
    set.mutate(
      { medicineId: values.medicineId, body: priceListItemToBody(values) },
      { onSuccess: () => (toast("Price saved"), onClose()), onError: (e) => setFormError(e.message) },
    );
  });
  return (
    <form id="pl-item-form" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {formError && (
        <Alert tone="critical" title="Not saved">
          {formError}
        </Alert>
      )}
      <Field label="Medicine" htmlFor="pli-medicine" required error={errors.medicineId?.message}>
        <MedicinePicker id="pli-medicine" value={medicineId} selectedLabel={item?.medicineName} disabled={Boolean(item)} invalid={!!errors.medicineId} onChange={(v) => setValue("medicineId", v, { shouldValidate: true })} />
      </Field>
      <Field label="Own price (₹)" htmlFor="pli-price" hint="Per unit, before GST. Beats the percentage." error={errors.price?.message}>
        <Input id="pli-price" inputMode="decimal" className="font-mono" invalid={!!errors.price} {...register("price")} />
      </Field>
      <Field label="Percent off (%)" htmlFor="pli-discount" hint="Off the general price, when there is no own price." error={errors.discountPercent?.message}>
        <Input id="pli-discount" inputMode="numeric" className="w-28 font-mono" invalid={!!errors.discountPercent} {...register("discountPercent")} />
      </Field>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={set.isPending}>
          {set.isPending ? "Saving…" : "Save price"}
        </Button>
      </div>
    </form>
  );
}

// One price list and the medicines that have their own price or percentage on it.
export function PriceListDetailPage({ id }: { id: string }) {
  const { hospital } = useSessionInfo();
  const canManage = usePermission("pharmacy.pricing.manage");
  const priceList = usePriceList(id);
  const list = useListState();
  const items = usePriceListItems(id, { page: list.query.page, pageSize: list.query.pageSize, search: list.query.search });
  const remove = useRemovePriceListItem(id);
  const [editing, setEditing] = useState<PharmacyPriceListItem | null | undefined>(undefined);

  if (priceList.isPending) return <PageSkeleton />;
  if (priceList.isError) {
    return (
      <Alert tone="critical" title="Price list could not load">
        {priceList.error.message}
      </Alert>
    );
  }
  const pl = priceList.data;
  const columns: Column<PharmacyPriceListItem>[] = [
    { key: "medicine", header: "Medicine", cell: (i) => (<div><div className="font-semibold">{i.medicineName}</div><div className="font-mono text-caption text-ink-muted">{i.medicineCode}</div></div>) },
    { key: "general", header: "General price", numeric: true, cell: (i) => <span className="font-mono">{formatMoney(i.generalPriceMinor, hospital.currency)}</span> },
    { key: "own", header: "Own price", numeric: true, cell: (i) => <span className="font-mono">{i.priceMinor == null ? "—" : formatMoney(i.priceMinor, hospital.currency)}</span> },
    { key: "pct", header: "Percent off", numeric: true, cell: (i) => (i.discountPercent == null ? "—" : `${i.discountPercent}%`) },
  ];
  return (
    <>
      <PageHeader
        title={pl.name}
        description={`${kindLabel(pl.kind)} · ${pl.discountPercent}% off the general price unless a medicine has its own · ${pl.isActive ? "in use" : "not in use"}`}
        actions={
          <div className="flex gap-2">
            <Link href="/pharmacy/price-lists" className={buttonClass("secondary")}>
              Back to price lists
            </Link>
            {canManage && (
              <Button onClick={() => setEditing(null)}>
                <Plus size={18} aria-hidden /> Add medicine price
              </Button>
            )}
          </div>
        }
      />
      <DataTable
        caption="Prices on this list"
        columns={columns}
        rows={items.data?.data}
        rowKey={(i) => i.medicineId}
        loading={items.isPending}
        busy={items.isPlaceholderData}
        error={items.error?.message}
        pagination={items.data && { ...items.data.meta, onPageChange: list.setPage }}
        emptyMessage={list.debouncedSearch ? "No medicine matches." : "No medicine has its own price on this list."}
        actionsHeader="Actions"
        actions={
          canManage
            ? (i) => (
                <div className="flex justify-end gap-1">
                  <Button variant="ghost" size="sm" onClick={() => setEditing(i)}>
                    Edit
                  </Button>
                  <Button variant="ghost" size="sm" disabled={remove.isPending} onClick={() => remove.mutate(i.medicineId, { onSuccess: () => toast("Price removed") })}>
                    Remove
                  </Button>
                </div>
              )
            : undefined
        }
        toolbar={<SearchInput label="Search medicines" placeholder="Name or code" value={list.search} onChange={list.setSearch} />}
      />
      <Dialog open={editing !== undefined} onClose={() => setEditing(undefined)} title={editing ? `Price for ${editing.medicineName}` : "Add medicine price"}>
        {editing !== undefined && <ItemForm key={editing?.medicineId ?? "new"} listId={id} item={editing} onClose={() => setEditing(undefined)} />}
      </Dialog>
    </>
  );
}
