"use client";

import { useState } from "react";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { DataTable, type Column } from "@/shared/components/data-table";
import { Dialog } from "@/shared/components/dialog";
import { Field, Input, Select } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { StatusPill } from "@/shared/components/status-pill";
import { usePermission } from "@/shared/hooks/use-permission";
import { formatMoney } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { useCreateStore, useStores, useUpdateStore } from "../hooks/use-stock-control";
import { STORE_KIND_LABEL, type PharmacyStore } from "../stock-control-types";

type Kind = "OPD_COUNTER" | "IPD_STORE" | "OTHER";

// Where stock is kept. Batches with no store are in the main store, which always exists.
export function StoresPage() {
  const { hospital } = useSessionInfo();
  const canManage = usePermission("pharmacy.stores.manage");
  const stores = useStores();
  const create = useCreateStore();
  const update = useUpdateStore();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [kind, setKind] = useState<Kind>("OTHER");
  const [error, setError] = useState<string | null>(null);

  const save = () => {
    setError(null);
    if (!code.trim() || !name.trim()) return setError("Enter a code and a name.");
    create.mutate({ code: code.trim(), name: name.trim(), kind }, { onSuccess: () => (toast("Store added"), setOpen(false), setCode(""), setName("")), onError: (e) => setError(e.message) });
  };

  const columns: Column<PharmacyStore>[] = [
    { key: "code", header: "Code", cell: (s) => <span className="font-mono">{s.code}</span> },
    { key: "name", header: "Store", cell: (s) => s.name },
    { key: "kind", header: "Kind", cell: (s) => STORE_KIND_LABEL[s.kind] },
    { key: "batches", header: "Batches", numeric: true, cell: (s) => s.batchCount },
    { key: "units", header: "Units", numeric: true, cell: (s) => s.unitCount },
    { key: "value", header: "Value at cost", numeric: true, cell: (s) => formatMoney(s.costValueMinor, hospital.currency) },
    { key: "status", header: "Status", cell: (s) => <StatusPill tone={s.isActive ? "success" : "neutral"}>{s.isActive ? "Active" : "Inactive"}</StatusPill> },
  ];

  return (
    <>
      <PageHeader title="Pharmacy stores" description="The main store, OPD counters and ward stores" actions={canManage && <Button onClick={() => setOpen(true)}>Add store</Button>} />
      <DataTable
        caption="Stores"
        columns={columns}
        rows={stores.data}
        rowKey={(s) => s.id ?? "main"}
        loading={stores.isPending}
        error={stores.error?.message}
        actionsHeader="Actions"
        actions={(s) =>
          canManage && s.id ? (
            <Button size="sm" variant="secondary" disabled={update.isPending} onClick={() => update.mutate({ id: s.id!, body: { isActive: !s.isActive, version: s.version } }, { onError: (e) => toast(e.message) })}>
              {s.isActive ? "Deactivate" : "Activate"}
            </Button>
          ) : null
        }
        emptyMessage="No stores."
      />
      <Dialog open={open} onClose={() => setOpen(false)} title="Add a store" footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={create.isPending} onClick={save}>Add store</Button></>}>
        <div className="flex flex-col gap-4">
          {error && <Alert tone="critical" title="Not saved">{error}</Alert>}
          <Field label="Code" htmlFor="st-code" required hint="Short, for example OPD1."><Input id="st-code" className="font-mono" value={code} onChange={(e) => setCode(e.target.value)} /></Field>
          <Field label="Name" htmlFor="st-name" required><Input id="st-name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Kind" htmlFor="st-kind">
            <Select id="st-kind" value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
              <option value="OPD_COUNTER">OPD counter</option>
              <option value="IPD_STORE">Ward store</option>
              <option value="OTHER">Other</option>
            </Select>
          </Field>
        </div>
      </Dialog>
    </>
  );
}

// A picker for a store: the main store (value "") and the active others.
export function StoreSelect({ id, value, onChange, label }: { id: string; value: string; onChange: (v: string) => void; label: string }) {
  const stores = useStores();
  return (
    <Select id={id} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {(stores.data ?? [{ id: null, name: "Main store", isActive: true } as PharmacyStore]).filter((s) => s.isActive).map((s) => (
        <option key={s.id ?? "main"} value={s.id ?? ""}>{s.name}</option>
      ))}
    </Select>
  );
}
