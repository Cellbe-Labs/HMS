"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useForm, useWatch } from "react-hook-form";
import { Alert } from "@/shared/components/alert";
import { Button, buttonClass } from "@/shared/components/button";
import { Card } from "@/shared/components/card";
import { DataTable, type Column } from "@/shared/components/data-table";
import { Checkbox, Field, Input, Select, Textarea } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { SearchInput } from "@/shared/components/search-input";
import { PageSkeleton } from "@/shared/components/skeleton";
import { StatusPill } from "@/shared/components/status-pill";
import { PICKER_PAGE_SIZE } from "@/shared/hooks/use-async-picker";
import { useListState } from "@/shared/hooks/use-list-state";
import { ApiError } from "@/shared/lib/api-client";
import { applyApiErrors } from "@/shared/lib/forms";
import { formatMoney } from "@/shared/lib/format";
import { toast } from "@/shared/lib/toast";
import { usePantryAdmitted, usePantryItems, usePantryOrderContext, usePlacePantryOrder } from "../hooks/use-pantry";
import { eatenByPatient, missingTags } from "../pantry-rules";
import { pantryOrderSchema, pantryOrderToBody, type PantryOrderFormInput, type PantryOrderFormValues } from "../schemas/pantry-schemas";
import { PANTRY_CATEGORY_LABELS, PANTRY_TAG_LABELS, type PantryAdmittedPatient, type PantryItem, type PantryOrderContext } from "../types";

// Step one when not started from an admission: find the admitted patient.
export function PantryPatientPicker() {
  const list = useListState();
  const admitted = usePantryAdmitted({ page: list.page, pageSize: 25, search: list.query.search });
  const columns: Column<PantryAdmittedPatient>[] = [
    {
      key: "patient",
      header: "Patient",
      cell: (a) => (
        <span className="flex flex-col">
          <span className="font-medium">{a.patientName}</span>
          <span className="font-mono text-caption text-ink-muted">{a.mrn}</span>
        </span>
      ),
    },
    { key: "admission", header: "Admission", cell: (a) => <span className="font-mono">{a.admissionNumber}</span> },
    { key: "bed", header: "Ward and bed", cell: (a) => `${a.wardName}, ${a.bedCode}` },
  ];
  return (
    <>
      <PageHeader title="New pantry order" description="Choose the admitted patient to order for." />
      <DataTable
        caption="Admitted patients"
        columns={columns}
        rows={admitted.data?.data}
        rowKey={(a) => a.admissionId}
        loading={admitted.isPending}
        busy={admitted.isPlaceholderData}
        error={admitted.error?.message}
        emptyMessage="No admitted patient found."
        rowHref={(a) => `/diet/admissions/${a.admissionId}/pantry`}
        toolbar={<SearchInput label="Find a patient" placeholder="Name, MRN, phone or admission number" value={list.search} onChange={list.setSearch} />}
        pagination={admitted.data && { ...admitted.data.meta, onPageChange: list.setPage }}
      />
    </>
  );
}

// Server-paged item browsing for PantryOrderForm: the form keeps the quantities typed on other pages.
export interface PantryItemBrowse {
  search: string;
  onSearchChange: (value: string) => void;
  meta?: { page: number; pageSize: number; total: number };
  onPageChange: (page: number) => void;
  loading?: boolean;
  busy?: boolean;
  error?: string;
}

export function PantryOrderForm({ context, items, browse, onPlaced }: { context: PantryOrderContext; items: PantryItem[]; browse?: PantryItemBrowse; onPlaced?: () => void }) {
  const place = usePlacePantryOrder(context.admissionId);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<PantryOrderFormInput, unknown, PantryOrderFormValues>({
    resolver: zodResolver(pantryOrderSchema),
    defaultValues: { orderedFor: "PATIENT", quantities: {}, notes: "", dietOverride: false, dietOverrideReason: "" },
  });
  const orderedFor = useWatch({ control, name: "orderedFor" });
  const quantities = useWatch({ control, name: "quantities" }) ?? {};
  const override = useWatch({ control, name: "dietOverride" });
  const forPatient = orderedFor === "PATIENT";
  const quantitiesError = errors.quantities?.root?.message ?? (typeof errors.quantities?.message === "string" ? errors.quantities.message : undefined);
  const diet = context.diet;
  const nilByMouth = forPatient && !!diet?.nilByMouth;

  // Items seen on any page, so the total and diet checks still count a quantity typed on a page left behind.
  const [seen, setSeen] = useState<Record<string, PantryItem>>({});
  if (items.some((i) => seen[i.id] !== i)) setSeen((prev) => ({ ...prev, ...Object.fromEntries(items.map((i) => [i.id, i])) }));
  const chosen = Object.values(seen).filter((i) => Number(quantities[i.id]) > 0);
  const conflicts = forPatient && diet && !diet.nilByMouth ? chosen.map((i) => ({ item: i, missing: missingTags(i, diet.needs) })).filter((c) => c.missing.length > 0) : [];
  const total = chosen.reduce((sum, i) => {
    const gross = i.priceMinor * Number(quantities[i.id]);
    return sum + gross + (i.taxName ? Math.round((gross * i.taxRateBasisPoints) / 10_000) : 0);
  }, 0);

  const itemColumns: Column<PantryItem>[] = [
    {
      key: "item",
      header: "Item",
      cell: (i) => (
        <span className="flex flex-col">
          <span className="font-medium">{i.name}</span>
          <span className="text-caption text-ink-muted">
            {PANTRY_CATEGORY_LABELS[i.category]}
            {i.dietTags.length > 0 && `, ${i.dietTags.map((t) => PANTRY_TAG_LABELS[t].toLowerCase()).join(", ")}`}
          </span>
        </span>
      ),
    },
    { key: "price", header: "Price", numeric: true, cell: (i) => formatMoney(i.priceMinor) },
    {
      key: "quantity",
      header: "Quantity",
      numeric: true,
      cell: (i) => (
        <>
          <label htmlFor={`pantry-qty-${i.id}`} className="sr-only">
            Quantity of {i.name}
          </label>
          <Input id={`pantry-qty-${i.id}`} inputMode="numeric" className="ml-auto w-20 text-right font-mono" disabled={nilByMouth && eatenByPatient(i.category)} invalid={!!errors.quantities?.[i.id]} {...register(`quantities.${i.id}`)} />
        </>
      ),
    },
  ];

  const submit = handleSubmit((values) => {
    setFormError(null);
    place.mutate(pantryOrderToBody(values), {
      onSuccess: (o) => {
        toast(`Pantry order${o.orderNumber ? ` ${o.orderNumber}` : ""} placed for bed ${o.bedCode}`);
        onPlaced?.();
      },
      onError: (error) => {
        if (error instanceof ApiError && error.code === "OVERRIDE_REASON_REQUIRED") setError("dietOverrideReason", { message: error.message });
        else setFormError(applyApiErrors(error, setError, ["notes", "dietOverrideReason"]));
      },
    });
  });

  if (!context.admitted) {
    return (
      <Alert tone="warning" title="Pantry orders are closed">
        This patient is discharged or recorded as deceased.
      </Alert>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {formError && (
        <Alert tone="warning" title="Order not placed">
          {formError}
        </Alert>
      )}
      <Card title="Deliver to" description={`${context.wardName}, bed ${context.bedCode}`}>
        <div className="flex flex-col gap-3">
          <p>
            Diet in force: <span className="font-medium">{diet ? diet.dietName : "No diet order"}</span>
            {diet && diet.needs.length > 0 && <span className="text-ink-muted"> (needs {diet.needs.map((n) => PANTRY_TAG_LABELS[n].toLowerCase()).join(", ")})</span>}
          </p>
          {context.allergies.length > 0 && (
            <p>
              Allergies: <StatusPill tone="critical">{context.allergies.join(", ")}</StatusPill>
            </p>
          )}
          <Field label="Order for" htmlFor="pantry-ordered-for">
            <Select id="pantry-ordered-for" className="max-w-64" {...register("orderedFor")}>
              <option value="PATIENT">Patient</option>
              <option value="ATTENDANT">Attendant</option>
            </Select>
          </Field>
        </div>
      </Card>
      {nilByMouth && (
        <Alert tone="critical" title="Patient is nil by mouth">
          Food and drinks cannot be ordered for the patient ({diet?.dietName}). Attendant items and toiletries can.
        </Alert>
      )}
      <Card title="Items" description="Type how many of each. Prices are fixed when the order is placed.">
        <DataTable
          caption="Pantry items to order"
          columns={itemColumns}
          rows={items}
          rowKey={(i) => i.id}
          loading={browse?.loading}
          busy={browse?.busy}
          error={browse?.error}
          emptyMessage={browse?.search ? "No item matches. Try fewer letters." : "The pantry menu has no available items."}
          toolbar={browse && <SearchInput label="Find an item" placeholder="Item name or code" value={browse.search} onChange={browse.onSearchChange} />}
          pagination={browse?.meta && { ...browse.meta, onPageChange: browse.onPageChange }}
        />
        {quantitiesError && <p className="mt-2 text-label text-critical">{quantitiesError}</p>}
        <p className="mt-3 text-right">
          Total with tax: <span className="font-mono font-medium">{formatMoney(total)}</span>
        </p>
      </Card>
      {conflicts.length > 0 && (
        <Alert tone="warning" title="Outside the patient's diet">
          {conflicts.map((c) => `${c.item.name} is not ${c.missing.map((m) => PANTRY_TAG_LABELS[m].toLowerCase()).join(" or ")}`).join(". ")}. Confirm with a reason to order anyway.
        </Alert>
      )}
      {conflicts.length > 0 && (
        <div className="flex flex-col gap-3">
          <Checkbox id="pantry-override" label="Order anyway" description="The reason is kept with the order" {...register("dietOverride")} />
          {override && (
            <Field label="Reason" htmlFor="pantry-override-reason" required error={errors.dietOverrideReason?.message}>
              <Input id="pantry-override-reason" invalid={!!errors.dietOverrideReason} {...register("dietOverrideReason")} />
            </Field>
          )}
        </div>
      )}
      <Field label="Notes for the pantry (optional)" htmlFor="pantry-notes" error={errors.notes?.message}>
        <Textarea id="pantry-notes" rows={2} {...register("notes")} />
      </Field>
      <div>
        <Button type="submit" disabled={place.isPending}>
          Place order
        </Button>
      </div>
    </form>
  );
}

export function NewPantryOrderPage({ admissionId, banner }: { admissionId: string; banner?: ReactNode }) {
  const router = useRouter();
  const context = usePantryOrderContext(admissionId);
  const list = useListState({ pageSize: PICKER_PAGE_SIZE });
  const items = usePantryItems({ page: list.page, pageSize: PICKER_PAGE_SIZE, search: list.query.search, sort: "name" });
  if (context.isPending) return <PageSkeleton variant="patient" />;
  if (context.error || !context.data) {
    return (
      <Alert tone="critical" title="The order screen could not load">
        {context.error?.message ?? "Go back and open it again."}
      </Alert>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {banner}
      <PageHeader
        title="New pantry order"
        description={`Admission ${context.data.admissionNumber}`}
        actions={
          <Link href="/diet/pantry" className={buttonClass("secondary")}>
            Open pantry queue
          </Link>
        }
      />
      <PantryOrderForm context={context.data} items={items.data?.data ?? []}
        browse={{
          search: list.search,
          onSearchChange: list.setSearch,
          meta: items.data?.meta,
          onPageChange: list.setPage,
          loading: items.isPending,
          busy: items.isPlaceholderData,
          error: items.error?.message,
        }}
        onPlaced={() => router.push("/diet/pantry")} />
    </div>
  );
}
