"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { FileText, Plus } from "lucide-react";
import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { DataTable, type Column } from "@/shared/components/data-table";
import { Dialog } from "@/shared/components/dialog";
import { Field, Input, Textarea } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { SearchInput } from "@/shared/components/search-input";
import { SkeletonList } from "@/shared/components/skeleton";
import { StatusPill } from "@/shared/components/status-pill";
import { useListState } from "@/shared/hooks/use-list-state";
import { usePermission } from "@/shared/hooks/use-permission";
import { apiUrl } from "@/shared/lib/api-client";
import { applyApiErrors } from "@/shared/lib/forms";
import { formatDate } from "@/shared/lib/format";
import { toast } from "@/shared/lib/toast";
import { useCreateExternalPrescription, useExternalPrescription, useExternalPrescriptions, useUploadExternalDocument } from "../hooks/use-safety";
import { externalPrescriptionSchema, externalToBody, type ExternalPrescriptionFormValues } from "../schemas/safety-schemas";
import type { PharmacyExternalPrescriptionSummary } from "../safety-types";

const FIELDS = ["patientName", "doctorName", "doctorRegistrationNumber", "clinic", "prescribedOn", "refillsAllowed", "notes"] as const;
const MAX_FILE_MB = 10;

function NewPrescriptionDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const create = useCreateExternalPrescription();
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<ExternalPrescriptionFormValues>({
    resolver: zodResolver(externalPrescriptionSchema),
    defaultValues: { patientId: "", patientName: "", doctorName: "", doctorRegistrationNumber: "", clinic: "", prescribedOn: "", refillsAllowed: "0", notes: "" },
  });
  const onSubmit = handleSubmit((values) => {
    setFormError(null);
    create.mutate(
      { body: externalToBody(values), file },
      {
        onSuccess: () => {
          toast("Prescription recorded");
          onClose();
        },
        onError: (error) => setFormError(applyApiErrors(error, setError, FIELDS)),
      },
    );
  });
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Record an outside prescription"
      description="Kept for at least two years. It cannot be deleted or changed afterwards."
      footer={
        <>
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="external-form" disabled={create.isPending}>
            Record prescription
          </Button>
        </>
      }
    >
      <form id="external-form" onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
        {formError && (
          <div className="sm:col-span-2">
            <Alert tone="critical" title="Not saved">
              {formError}
            </Alert>
          </div>
        )}
        <Field label="Patient's name" htmlFor="ext-patient" required error={errors.patientName?.message}>
          <Input id="ext-patient" invalid={!!errors.patientName} {...register("patientName")} />
        </Field>
        <Field label="Date on the prescription" htmlFor="ext-date" required error={errors.prescribedOn?.message}>
          <Input id="ext-date" type="date" invalid={!!errors.prescribedOn} {...register("prescribedOn")} />
        </Field>
        <Field label="Doctor's name" htmlFor="ext-doctor" required error={errors.doctorName?.message}>
          <Input id="ext-doctor" invalid={!!errors.doctorName} {...register("doctorName")} />
        </Field>
        <Field label="Registration number" htmlFor="ext-reg" required error={errors.doctorRegistrationNumber?.message}>
          <Input id="ext-reg" className="font-mono" invalid={!!errors.doctorRegistrationNumber} {...register("doctorRegistrationNumber")} />
        </Field>
        <Field label="Clinic or hospital" htmlFor="ext-clinic" error={errors.clinic?.message}>
          <Input id="ext-clinic" invalid={!!errors.clinic} {...register("clinic")} />
        </Field>
        <Field label="Refills allowed" htmlFor="ext-refills" error={errors.refillsAllowed?.message} hint="Extra fills after the first, as the doctor wrote.">
          <Input id="ext-refills" inputMode="numeric" className="font-mono" invalid={!!errors.refillsAllowed} {...register("refillsAllowed")} />
        </Field>
        <Field label="Image of the prescription" htmlFor="ext-file" error={fileError ?? undefined} hint="PDF, JPEG or PNG." className="sm:col-span-2">
          <input
            id="ext-file"
            type="file"
            accept="application/pdf,image/jpeg,image/png"
            className="text-body"
            onChange={(e) => {
              const picked = e.target.files?.[0] ?? null;
              if (picked && picked.size > MAX_FILE_MB * 1024 * 1024) {
                setFile(null);
                setFileError(`Choose a file under ${MAX_FILE_MB} MB.`);
                return;
              }
              setFileError(null);
              setFile(picked);
            }}
          />
        </Field>
        <Field label="Notes" htmlFor="ext-notes" error={errors.notes?.message} className="sm:col-span-2">
          <Textarea id="ext-notes" rows={2} invalid={!!errors.notes} {...register("notes")} />
        </Field>
      </form>
    </Dialog>
  );
}

function DetailDialog({ id, onClose }: { id: string | null; onClose: () => void }) {
  const detail = useExternalPrescription(id);
  const canManage = usePermission("pharmacy.external_rx.manage");
  const upload = useUploadExternalDocument();
  const input = useRef<HTMLInputElement>(null);
  const d = detail.data;
  return (
    <Dialog open={Boolean(id)} onClose={onClose} title="Outside prescription" footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
      {detail.isError ? (
        <Alert tone="critical" title="Prescription could not load">
          {detail.error.message}
        </Alert>
      ) : !d ? (
        <SkeletonList rows={3} label="Loading the prescription" />
      ) : (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
          <dt className="text-ink-muted">Patient</dt>
          <dd>{d.patientName}</dd>
          <dt className="text-ink-muted">Doctor</dt>
          <dd>
            {d.doctorName} <span className="font-mono text-label">({d.doctorRegistrationNumber})</span>
          </dd>
          <dt className="text-ink-muted">Clinic</dt>
          <dd>{d.clinic ?? "Not given"}</dd>
          <dt className="text-ink-muted">Dated</dt>
          <dd>{formatDate(d.prescribedOn, "UTC")}</dd>
          <dt className="text-ink-muted">Refills</dt>
          <dd>
            {d.refillsUsed} of {d.refillsAllowed} used
          </dd>
          <dt className="text-ink-muted">Kept until</dt>
          <dd>{formatDate(d.retainUntil, "UTC")}</dd>
          {d.notes && (
            <>
              <dt className="text-ink-muted">Notes</dt>
              <dd>{d.notes}</dd>
            </>
          )}
          <dt className="text-ink-muted">Image</dt>
          <dd>
            {d.hasDocument ? (
              <a className="text-primary underline" href={apiUrl(`/pharmacy/external-prescriptions/${d.id}/document`)} target="_blank" rel="noreferrer">
                Open {d.documentName ?? "the image"}
              </a>
            ) : canManage ? (
              <>
                <input
                  ref={input}
                  type="file"
                  aria-label="Prescription image"
                  accept="application/pdf,image/jpeg,image/png"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) upload.mutate({ id: d.id, file }, { onSuccess: () => toast("Image attached") });
                  }}
                />
                {upload.isError && <span className="block text-label text-critical">{upload.error.message}</span>}
              </>
            ) : (
              "None attached"
            )}
          </dd>
          <dt className="text-ink-muted">Sales</dt>
          <dd>{d.sales.length === 0 ? "None yet" : d.sales.map((s) => s.saleNumber).join(", ")}</dd>
        </dl>
      )}
    </Dialog>
  );
}

export function ExternalPrescriptionsPage() {
  const canManage = usePermission("pharmacy.external_rx.manage");
  const list = useListState();
  const rows = useExternalPrescriptions(list.query);
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const columns: Column<PharmacyExternalPrescriptionSummary>[] = [
    { key: "patient", header: "Patient", cell: (r) => r.patientName },
    { key: "doctor", header: "Doctor", cell: (r) => <div>{r.doctorName}<div className="font-mono text-caption text-ink-muted">{r.doctorRegistrationNumber}</div></div> },
    { key: "clinic", header: "Clinic", cell: (r) => r.clinic ?? "" },
    { key: "date", header: "Dated", cell: (r) => <span className="whitespace-nowrap">{formatDate(r.prescribedOn, "UTC")}</span> },
    { key: "refills", header: "Refills used", numeric: true, cell: (r) => `${r.refillsUsed} / ${r.refillsAllowed}` },
    { key: "image", header: "Image", cell: (r) => <StatusPill tone={r.hasDocument ? "success" : "warning"}>{r.hasDocument ? "Attached" : "Missing"}</StatusPill> },
  ];
  return (
    <>
      <PageHeader
        title="Outside prescriptions"
        description="Prescriptions from other doctors, kept for two years"
        actions={
          canManage && (
            <Button onClick={() => setAdding(true)}>
              <Plus size={18} aria-hidden /> Record prescription
            </Button>
          )
        }
      />
      <DataTable
        caption="Outside prescriptions"
        columns={columns}
        rows={rows.data?.data}
        rowKey={(r) => r.id}
        loading={rows.isPending}
        busy={rows.isPlaceholderData}
        error={rows.error?.message}
        pagination={rows.data && { ...rows.data.meta, onPageChange: list.setPage }}
        emptyMessage={list.debouncedSearch ? "No prescription matches." : "No outside prescriptions recorded."}
        toolbar={<SearchInput label="Search prescriptions" placeholder="Patient, doctor, clinic or registration" value={list.search} onChange={list.setSearch} />}
        actions={(r) => (
          <Button variant="ghost" size="sm" onClick={() => setOpenId(r.id)}>
            <FileText size={16} aria-hidden /> View
          </Button>
        )}
      />
      {adding && <NewPrescriptionDialog open onClose={() => setAdding(false)} />}
      <DetailDialog id={openId} onClose={() => setOpenId(null)} />
    </>
  );
}
