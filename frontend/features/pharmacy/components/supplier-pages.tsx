"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { useHospital } from "@/features/settings";
import { Alert } from "@/shared/components/alert";
import { Button, buttonClass } from "@/shared/components/button";
import { Card } from "@/shared/components/card";
import { DataTable, type Column } from "@/shared/components/data-table";
import { DatePicker } from "@/shared/components/date-picker";
import { DetailList, DetailRow } from "@/shared/components/detail-list";
import { Dialog } from "@/shared/components/dialog";
import { Field, Input, Select } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { PrintLayout } from "@/shared/components/print-layout";
import { SearchInput } from "@/shared/components/search-input";
import { PageSkeleton } from "@/shared/components/skeleton";
import { StatCard } from "@/shared/components/stat-card";
import { StatusPill } from "@/shared/components/status-pill";
import { useListState } from "@/shared/hooks/use-list-state";
import { usePermission } from "@/shared/hooks/use-permission";
import { ApiError } from "@/shared/lib/api-client";
import { formatDate, formatDateTime, formatMoney } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { formErrorOf } from "../api/pharmacy-api";
import {
  useCreatePayment,
  usePayables,
  useSupplierDetail,
  useSupplierMaster,
  useSupplierPayments,
  useSupplierStatement,
  useUpdateSupplierTerms,
} from "../hooks/use-procurement";
import { usePurchases } from "../hooks/use-pharmacy";
import { paymentSchema, paymentToBody, supplierTermsSchema, type PaymentFormInput, type PaymentValues, type SupplierTermsInput, type SupplierTermsValues } from "../schemas/pharmacy-schemas";
import { PAYMENT_MODE_LABEL, type PharmacyAgeing, type PharmacyPayableSummary, type PharmacySupplierPayment, type PharmacySupplierSummary } from "../types";
import { SupplierPicker } from "./pickers";

// ---- Supplier list ------------------------------------------------------------------------

export function SuppliersPage() {
  const list = useListState();
  const suppliers = useSupplierMaster(list.query);
  const columns: Column<PharmacySupplierSummary>[] = [
    { key: "name", header: "Supplier", cell: (s) => <span className="font-medium">{s.name}</span> },
    { key: "gstin", header: "GSTIN", cell: (s) => (s.gstin ? <span className="font-mono">{s.gstin}</span> : "—") },
    { key: "dl", header: "Drug licence", cell: (s) => (s.drugLicenceNumber ? <span className="font-mono">{s.drugLicenceNumber}</span> : "—") },
    { key: "terms", header: "Credit terms", numeric: true, cell: (s) => (s.paymentTermsDays == null ? "—" : `${s.paymentTermsDays} days`) },
    { key: "phone", header: "Phone", cell: (s) => s.phone ?? "—" },
    { key: "active", header: "Status", cell: (s) => <StatusPill tone={s.isActive ? "success" : "neutral"}>{s.isActive ? "Active" : "Inactive"}</StatusPill> },
  ];
  return (
    <>
      <PageHeader title="Suppliers" description="From the central store list, with licence and credit terms" />
      <DataTable
        caption="Suppliers"
        columns={columns}
        rows={suppliers.data?.data}
        rowKey={(s) => s.id}
        rowHref={(s) => `/pharmacy/suppliers/${s.id}`}
        loading={suppliers.isPending}
        busy={suppliers.isPlaceholderData}
        error={suppliers.error?.message}
        pagination={suppliers.data && { ...suppliers.data.meta, onPageChange: list.setPage }}
        emptyMessage="No suppliers yet. Add them under Store, Suppliers."
        toolbar={<SearchInput label="Search suppliers" placeholder="Supplier name" value={list.search} onChange={list.setSearch} />}
      />
    </>
  );
}

function AgeingCards({ ageing }: { ageing: PharmacyAgeing }) {
  const { hospital } = useSessionInfo();
  const money = (minor: number) => formatMoney(minor, hospital.currency);
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      <StatCard label="Outstanding" value={money(ageing.outstandingMinor)} />
      <StatCard label="0 to 30 days" value={money(ageing.bucket0to30Minor)} />
      <StatCard label="31 to 60 days" value={money(ageing.bucket31to60Minor)} />
      <StatCard label="61 to 90 days" value={money(ageing.bucket61to90Minor)} />
      <StatCard label="Over 90 days" value={money(ageing.bucket90PlusMinor)} />
    </div>
  );
}

// ---- One supplier ---------------------------------------------------------------------------

export function SupplierDetailPage({ supplierId }: { supplierId: string }) {
  const { hospital } = useSessionInfo();
  const canEdit = usePermission("pharmacy.suppliers.manage");
  const canPay = usePermission("pharmacy.payments.manage");
  const supplier = useSupplierDetail(supplierId);
  const purchases = usePurchases({ page: 1, pageSize: 10, supplierId });
  const payments = useSupplierPayments({ page: 1, pageSize: 10, supplierId });
  const [editing, setEditing] = useState(false);
  const [paying, setPaying] = useState(false);

  if (supplier.isPending) return <PageSkeleton />;
  if (supplier.isError) {
    const missing = supplier.error instanceof ApiError && supplier.error.status === 404;
    return <Alert tone={missing ? "warning" : "critical"} title={missing ? "Supplier not found" : "Supplier could not load"}>{supplier.error.message}</Alert>;
  }
  const s = supplier.data;
  const money = (minor: number) => formatMoney(minor, hospital.currency);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={s.name}
        description={s.isActive ? "Supplier" : "Inactive supplier"}
        actions={
          <>
            <Link href="/pharmacy/suppliers" className={buttonClass("secondary")}>Back to suppliers</Link>
            <Link href={`/pharmacy/suppliers/${s.id}/statement`} className={buttonClass("secondary")}>Statement</Link>
            {canPay && s.outstandingMinor > 0 && <Button onClick={() => setPaying(true)}>Record payment</Button>}
          </>
        }
      />
      <AgeingCards ageing={s} />
      <Card title="Licence and terms" action={canEdit ? <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>Edit</Button> : undefined}>
        <DetailList>
          <DetailRow label="GSTIN">{s.gstin ? <span className="font-mono">{s.gstin}</span> : null}</DetailRow>
          <DetailRow label="Drug licence">{s.drugLicenceNumber ? <span className="font-mono">{s.drugLicenceNumber}</span> : null}</DetailRow>
          <DetailRow label="Credit terms">{s.paymentTermsDays == null ? null : `${s.paymentTermsDays} days from the invoice`}</DetailRow>
          <DetailRow label="Contact">{[s.contactPerson, s.phone, s.email].filter(Boolean).join(" · ") || null}</DetailRow>
          <DetailRow label="Address">{[s.address, s.city, s.state, s.postalCode].filter(Boolean).join(", ") || null}</DetailRow>
          <DetailRow label="Last purchase">{s.lastPurchaseAt ? formatDateTime(s.lastPurchaseAt, hospital.timezone) : null}</DetailRow>
        </DetailList>
      </Card>
      <DataTable
        caption="Purchases from this supplier"
        rows={purchases.data?.data}
        rowKey={(p) => p.id}
        rowHref={(p) => `/pharmacy/purchases/${p.id}`}
        loading={purchases.isPending}
        emptyMessage="Nothing received from this supplier yet."
        columns={[
          { key: "grn", header: "GRN", cell: (p) => <span className="font-mono">{p.purchaseNumber}</span> },
          { key: "at", header: "Received", cell: (p) => <span className="font-mono">{formatDateTime(p.receivedAt, hospital.timezone)}</span> },
          { key: "inv", header: "Invoice", cell: (p) => p.supplierInvoiceNumber ?? "—" },
          { key: "status", header: "Status", cell: (p) => <StatusPill tone={p.status === "REVERSED" ? "neutral" : "success"}>{p.status === "REVERSED" ? "Reversed" : "Received"}</StatusPill> },
          { key: "total", header: "Total", numeric: true, cell: (p) => money(p.totalMinor) },
        ]}
      />
      <PaymentsTable rows={payments.data?.data} loading={payments.isPending} />
      {editing && <TermsDialog supplier={s} onClose={() => setEditing(false)} />}
      {paying && <PaymentDialog supplierId={s.id} supplierName={s.name} outstandingMinor={s.outstandingMinor} onClose={() => setPaying(false)} />}
    </div>
  );
}

function TermsDialog({ supplier, onClose }: { supplier: { id: string; gstin: string | null; drugLicenceNumber: string | null; paymentTermsDays: number | null; version: number }; onClose: () => void }) {
  const update = useUpdateSupplierTerms(supplier.id);
  const [formError, setFormError] = useState<{ title: string; message: string } | null>(null);
  const { register, handleSubmit, setError, formState: { errors } } = useForm<SupplierTermsInput, unknown, SupplierTermsValues>({
    resolver: zodResolver(supplierTermsSchema),
    defaultValues: { gstin: supplier.gstin ?? "", drugLicenceNumber: supplier.drugLicenceNumber ?? "", paymentTermsDays: supplier.paymentTermsDays == null ? "" : String(supplier.paymentTermsDays) },
  });
  const onSubmit = handleSubmit((values) => {
    setFormError(null);
    update.mutate({ ...values, version: supplier.version }, { onSuccess: () => { toast("Supplier saved"); onClose(); }, onError: (e) => setFormError(formErrorOf(e, setError, ["gstin", "drugLicenceNumber", "paymentTermsDays"])) });
  });
  return (
    <Dialog open onClose={onClose} title="Licence and credit terms" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={update.isPending} onClick={() => void onSubmit()}>{update.isPending ? "Saving…" : "Save supplier"}</Button></>}>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
        {formError && <Alert tone="critical" title={formError.title}>{formError.message}</Alert>}
        <Field label="GSTIN" htmlFor="sup-gstin" error={errors.gstin?.message}><Input id="sup-gstin" className="font-mono" invalid={!!errors.gstin} {...register("gstin")} /></Field>
        <Field label="Drug licence number" htmlFor="sup-dl" error={errors.drugLicenceNumber?.message}><Input id="sup-dl" className="font-mono" invalid={!!errors.drugLicenceNumber} {...register("drugLicenceNumber")} /></Field>
        <Field label="Credit terms (days)" htmlFor="sup-terms" error={errors.paymentTermsDays?.message}><Input id="sup-terms" inputMode="numeric" className="font-mono" invalid={!!errors.paymentTermsDays} {...register("paymentTermsDays")} /></Field>
      </form>
    </Dialog>
  );
}

// ---- Payments ---------------------------------------------------------------------------------

function PaymentsTable({ rows, loading }: { rows: PharmacySupplierPayment[] | undefined; loading: boolean }) {
  const { hospital } = useSessionInfo();
  return (
    <DataTable
      caption="Payments"
      rows={rows}
      rowKey={(p) => p.id}
      loading={loading}
      emptyMessage="No payments recorded."
      columns={[
        { key: "no", header: "Payment", cell: (p) => <span className="font-mono">{p.paymentNumber}</span> },
        { key: "date", header: "Paid on", cell: (p) => <span className="font-mono">{formatDate(p.paidOn, "UTC")}</span> },
        { key: "supplier", header: "Supplier", cell: (p) => p.supplierName },
        { key: "mode", header: "Mode", cell: (p) => `${PAYMENT_MODE_LABEL[p.mode]}${p.reference ? ` · ${p.reference}` : ""}` },
        { key: "grn", header: "Against", cell: (p) => (p.purchaseNumber ? <span className="font-mono">{p.purchaseNumber}</span> : "Oldest invoices") },
        { key: "amount", header: "Amount", numeric: true, cell: (p) => formatMoney(p.amountMinor, hospital.currency) },
      ]}
    />
  );
}

export function PaymentDialog({ supplierId, supplierName, outstandingMinor, onClose }: { supplierId?: string; supplierName?: string; outstandingMinor?: number; onClose: () => void }) {
  const { hospital } = useSessionInfo();
  const pay = useCreatePayment();
  const [formError, setFormError] = useState<{ title: string; message: string } | null>(null);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: hospital.timezone }).format(new Date());
  const { register, control, handleSubmit, setError, formState: { errors } } = useForm<PaymentFormInput, unknown, PaymentValues>({
    resolver: zodResolver(paymentSchema),
    defaultValues: { supplierId: supplierId ?? "", purchaseId: "", amount: "", mode: "BANK", reference: "", paidOn: today, note: "" },
  });
  const onSubmit = handleSubmit((values) => {
    setFormError(null);
    pay.mutate(paymentToBody(values), { onSuccess: (p) => { toast(`${p.paymentNumber} recorded`); onClose(); }, onError: (e) => setFormError(formErrorOf(e, setError, ["supplierId", "amount", "mode", "reference", "paidOn", "note"])) });
  });
  return (
    <Dialog open onClose={onClose} title="Record payment to supplier" description={outstandingMinor === undefined ? undefined : `${supplierName} is owed ${formatMoney(outstandingMinor, hospital.currency)}`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={pay.isPending} onClick={() => void onSubmit()}>{pay.isPending ? "Saving…" : "Record payment"}</Button></>}>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
        {formError && <Alert tone="critical" title={formError.title}>{formError.message}</Alert>}
        {!supplierId && (
          <Field label="Supplier" htmlFor="pay-supplier" required error={errors.supplierId?.message}>
            <Controller control={control} name="supplierId" render={({ field }) => <SupplierPicker id="pay-supplier" invalid={!!errors.supplierId} {...field} />} />
          </Field>
        )}
        <Field label="Amount (₹)" htmlFor="pay-amount" required error={errors.amount?.message}><Input id="pay-amount" inputMode="decimal" className="font-mono" invalid={!!errors.amount} {...register("amount")} /></Field>
        <Field label="Paid by" htmlFor="pay-mode" required error={errors.mode?.message}>
          <Select id="pay-mode" invalid={!!errors.mode} {...register("mode")}>
            {Object.entries(PAYMENT_MODE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Field>
        <Field label="Cheque no., bank or UPI reference" htmlFor="pay-ref" hint="Not needed for cash" error={errors.reference?.message}><Input id="pay-ref" className="font-mono" invalid={!!errors.reference} {...register("reference")} /></Field>
        <Field label="Paid on" htmlFor="pay-date" required error={errors.paidOn?.message}><DatePicker id="pay-date" invalid={!!errors.paidOn} {...register("paidOn")} /></Field>
        <Field label="Note (optional)" htmlFor="pay-note" error={errors.note?.message}><Input id="pay-note" invalid={!!errors.note} {...register("note")} /></Field>
      </form>
    </Dialog>
  );
}

// ---- Payables and payments list --------------------------------------------------------------

export function PayablesPage() {
  const { hospital } = useSessionInfo();
  const canPay = usePermission("pharmacy.payments.manage");
  const list = useListState();
  const payables = usePayables(list.query);
  const payments = useSupplierPayments({ page: 1, pageSize: 10 });
  const [paying, setPaying] = useState(false);
  const money = (minor: number) => formatMoney(minor, hospital.currency);
  const columns: Column<PharmacyPayableSummary>[] = [
    { key: "supplier", header: "Supplier", cell: (r) => <Link className="font-medium text-primary underline" href={`/pharmacy/suppliers/${r.supplierId}`}>{r.supplierName}</Link> },
    { key: "terms", header: "Terms", numeric: true, cell: (r) => (r.paymentTermsDays == null ? "—" : `${r.paymentTermsDays} d`) },
    { key: "b1", header: "0 to 30", numeric: true, cell: (r) => money(r.bucket0to30Minor) },
    { key: "b2", header: "31 to 60", numeric: true, cell: (r) => money(r.bucket31to60Minor) },
    { key: "b3", header: "61 to 90", numeric: true, cell: (r) => money(r.bucket61to90Minor) },
    { key: "b4", header: "Over 90", numeric: true, cell: (r) => <span className={r.bucket90PlusMinor > 0 ? "text-critical" : ""}>{money(r.bucket90PlusMinor)}</span> },
    { key: "total", header: "Outstanding", numeric: true, cell: (r) => <span className="font-medium">{money(r.outstandingMinor)}</span> },
  ];
  return (
    <>
      <PageHeader title="Supplier payments" description="What is owed to suppliers, by age of the invoice" actions={canPay && <Button onClick={() => setPaying(true)}>Record payment</Button>} />
      {payables.data && <AgeingCards ageing={payables.data.summary} />}
      <DataTable
        caption="Outstanding by supplier"
        columns={columns}
        rows={payables.data?.data}
        rowKey={(r) => r.supplierId}
        loading={payables.isPending}
        busy={payables.isPlaceholderData}
        error={payables.error?.message}
        pagination={payables.data && { ...payables.data.meta, onPageChange: list.setPage }}
        emptyMessage="Nothing is owed to any supplier."
        toolbar={<SearchInput label="Search suppliers" placeholder="Supplier name" value={list.search} onChange={list.setSearch} />}
      />
      <h2 className="text-section-title">Recent payments</h2>
      <PaymentsTable rows={payments.data?.data} loading={payments.isPending} />
      {paying && <PaymentDialog onClose={() => setPaying(false)} />}
    </>
  );
}

// ---- Statement -------------------------------------------------------------------------------

const cell = "border border-black/40 px-1.5 py-1";

export function SupplierStatementPage({ supplierId }: { supplierId: string }) {
  const { hospital: session } = useSessionInfo();
  const hospital = useHospital();
  const [range, setRange] = useState<{ from?: string; to?: string }>({});
  const statement = useSupplierStatement(supplierId, range);
  const money = (minor: number) => formatMoney(minor, session.currency);

  if (hospital.isPending) return <PageSkeleton />;
  if (hospital.isError) return <Alert tone="critical" title="Hospital details could not load">{hospital.error.message}</Alert>;
  const st = statement.data;
  const period = [range.from && `from ${formatDate(range.from, "UTC")}`, range.to && `to ${formatDate(range.to, "UTC")}`].filter(Boolean).join(" ") || "all dates";

  return (
    <PrintLayout
      hospital={hospital.data}
      title="Supplier statement"
      subtitle={st ? `${st.supplierName}, ${period}` : undefined}
      backHref={`/pharmacy/suppliers/${supplierId}`}
      backLabel="Back to supplier"
      actions={
        <div className="flex items-center gap-2">
          <DatePicker aria-label="From" value={range.from ?? ""} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value || undefined }))} />
          <DatePicker aria-label="To" value={range.to ?? ""} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value || undefined }))} />
        </div>
      }
    >
      {statement.isPending && <PageSkeleton />}
      {statement.isError && <Alert tone="critical" title="Statement could not load">{statement.error.message}</Alert>}
      {st && (
        <>
          <div className="mb-3 text-[9pt]">
            <p className="font-semibold">{st.supplierName}</p>
            {st.address && <p>{st.address}</p>}
            {st.gstin && <p>GSTIN: <span className="font-mono">{st.gstin}</span></p>}
            {st.drugLicenceNumber && <p>Drug licence: <span className="font-mono">{st.drugLicenceNumber}</span></p>}
          </div>
          <table className="w-full border-collapse text-[9pt]" aria-label="Statement">
            <thead>
              <tr className="text-left">
                <th className={cell}>Date</th>
                <th className={cell}>Reference</th>
                <th className={cell}>Details</th>
                <th className={`${cell} text-right`}>Invoiced</th>
                <th className={`${cell} text-right`}>Paid or credited</th>
                <th className={`${cell} text-right`}>Balance</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className={cell} colSpan={5}>Opening balance</td>
                <td className={`${cell} text-right font-mono`}>{money(st.openingMinor)}</td>
              </tr>
              {st.entries.map((e, i) => (
                <tr key={`${e.reference}-${i}`}>
                  <td className={`${cell} font-mono`}>{formatDate(e.date, "UTC")}</td>
                  <td className={`${cell} font-mono`}>{e.reference}</td>
                  <td className={cell}>{e.description}</td>
                  <td className={`${cell} text-right font-mono`}>{e.debitMinor ? money(e.debitMinor) : ""}</td>
                  <td className={`${cell} text-right font-mono`}>{e.creditMinor ? money(e.creditMinor) : ""}</td>
                  <td className={`${cell} text-right font-mono`}>{money(e.balanceMinor)}</td>
                </tr>
              ))}
              <tr>
                <td className={`${cell} font-semibold`} colSpan={5}>Closing balance owed</td>
                <td className={`${cell} text-right font-mono font-semibold`}>{money(st.closingMinor)}</td>
              </tr>
            </tbody>
          </table>
        </>
      )}
    </PrintLayout>
  );
}
