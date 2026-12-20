"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { FileSignature } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import type { z } from "zod";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { DataTable, type Column } from "@/shared/components/data-table";
import { Dialog } from "@/shared/components/dialog";
import { Checkbox, Field, Input, Select, Textarea } from "@/shared/components/field";
import { SignaturePad } from "@/shared/components/signature-pad";
import { StatusPill } from "@/shared/components/status-pill";
import { usePermission } from "@/shared/hooks/use-permission";
import { formatDateTime } from "@/shared/lib/format";
import { applyApiErrors } from "@/shared/lib/forms";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { patientsApi } from "../api/patients-api";
import { useConsents, useDocuments, useRecordConsent, useWithdrawConsent } from "../hooks/use-patients";
import { consentSchema, withdrawSchema, type ConsentBody, type ConsentFormInput } from "../schemas/consent-schemas";
import { CONSENT_DECLARATION, relationLabel } from "../consent-text";
import { ID_PROOF_LABELS } from "../labels";
import {
  CONSENT_LANGUAGES,
  CONSENT_RELATION_LABELS,
  CONSENT_RELATIONS,
  CONSENT_TYPE_LABELS,
  CONSENT_TYPES,
  CONSENT_TYPES_NEEDING_DETAILS,
  ID_PROOF_TYPES,
  INFORMED_CONSENT_TYPES,
  type Consent,
} from "../types";

function RecordConsentDialog({ patientId, patientName, open, onClose }: { patientId: string; patientName: string; open: boolean; onClose: () => void }) {
  const record = useRecordConsent(patientId);
  const documents = useDocuments(patientId);
  const forms = documents.data?.filter((d) => d.kind === "CONSENT_FORM") ?? [];
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setError,
    reset,
    formState: { errors },
  } = useForm<ConsentFormInput, unknown, ConsentBody>({
    resolver: zodResolver(consentSchema),
    defaultValues: {
      type: "" as ConsentFormInput["type"],
      details: "",
      nature: "",
      risks: "",
      alternatives: "",
      benefits: "",
      givenBy: "PATIENT",
      signerName: patientName,
      signerRelation: "",
      guardianIdType: "",
      guardianIdNumber: "",
      signedWith: "SIGNATURE",
      witnessName: "",
      witnessRelation: "",
      doctorName: "",
      doctorRegistrationNumber: "",
      language: "",
      byInterpreter: false,
      interpreterName: "",
      place: "",
      declarationAccepted: false,
      signaturePng: null,
      documentId: "",
    },
  });
  const [type, givenBy, signedWith, byInterpreter] = useWatch({ control, name: ["type", "givenBy", "signedWith", "byInterpreter"] });
  const informed = INFORMED_CONSENT_TYPES.includes(type);
  const close = () => {
    reset();
    setFormError(null);
    onClose();
  };
  const submit = handleSubmit((body) => {
    setFormError(null);
    record.mutate(body, {
      onSuccess: () => {
        close();
        toast("Consent recorded");
      },
      onError: (error) =>
        setFormError(
          applyApiErrors(error, setError, ["type", "details", "risks", "signerName", "signerRelation", "witnessName", "doctorName", "language", "interpreterName", "signaturePng", "documentId"]),
        ),
    });
  });
  const mark = signedWith === "THUMB_IMPRESSION" ? "Left-thumb impression" : "Signature";

  return (
    <Dialog
      open={open}
      onClose={close}
      title="Record consent"
      description="Explain it in a language the patient understands and answer their questions. A patient under 18 cannot sign: a parent or guardian does."
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" form="consent-form" disabled={record.isPending}>
            {record.isPending ? "Saving…" : "Record consent"}
          </Button>
        </>
      }
    >
      <form id="consent-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        {formError && (
          <div className="sm:col-span-2">
            <Alert tone="critical" title="Not recorded">
              {formError}
            </Alert>
          </div>
        )}
        <Field label="Consent for" htmlFor="consent-type" required error={errors.type?.message}>
          <Select id="consent-type" invalid={!!errors.type} {...register("type")}>
            <option value="">Choose</option>
            {CONSENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {CONSENT_TYPE_LABELS[t]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Explained in" htmlFor="consent-lang" hint="A language the patient understands" error={errors.language?.message}>
          <Select id="consent-lang" invalid={!!errors.language} {...register("language")}>
            <option value="">Choose</option>
            {CONSENT_LANGUAGES.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
        <div className="sm:col-span-2">
          <Checkbox id="consent-interpreter" label="Explained by an interpreter" {...register("byInterpreter")} />
        </div>
        {byInterpreter && (
          <Field label="Interpreter's name" htmlFor="consent-interpreter-name" required error={errors.interpreterName?.message} className="sm:col-span-2">
            <Input id="consent-interpreter-name" invalid={!!errors.interpreterName} {...register("interpreterName")} />
          </Field>
        )}
        <Field
          label={CONSENT_TYPES_NEEDING_DETAILS.includes(type) ? "Procedure or treatment" : "Details (optional)"}
          htmlFor="consent-details"
          required={CONSENT_TYPES_NEEDING_DETAILS.includes(type)}
          error={errors.details?.message}
          className="sm:col-span-2"
        >
          <Input id="consent-details" invalid={!!errors.details} {...register("details")} />
        </Field>
        {informed && (
          <>
            <Field label="Nature of the procedure" htmlFor="consent-nature" className="sm:col-span-2">
              <Textarea id="consent-nature" rows={2} {...register("nature")} />
            </Field>
            <Field label="Risks and complications explained" htmlFor="consent-risks" required error={errors.risks?.message} className="sm:col-span-2">
              <Textarea id="consent-risks" rows={2} invalid={!!errors.risks} {...register("risks")} />
            </Field>
            <Field label="Alternatives" htmlFor="consent-alternatives">
              <Textarea id="consent-alternatives" rows={2} {...register("alternatives")} />
            </Field>
            <Field label="Expected benefits" htmlFor="consent-benefits">
              <Textarea id="consent-benefits" rows={2} {...register("benefits")} />
            </Field>
          </>
        )}
        <Field label="Doctor who explained it" htmlFor="consent-doctor" required={informed} error={errors.doctorName?.message}>
          <Input id="consent-doctor" invalid={!!errors.doctorName} {...register("doctorName")} />
        </Field>
        <Field label="Doctor's registration no." htmlFor="consent-doctor-reg" hint="Medical council">
          <Input id="consent-doctor-reg" className="font-mono" {...register("doctorRegistrationNumber")} />
        </Field>
        <Field label="Signed by" htmlFor="consent-given-by" required>
          <Select id="consent-given-by" {...register("givenBy")}>
            <option value="PATIENT">The patient (18 or over)</option>
            <option value="GUARDIAN">Guardian or legal representative</option>
          </Select>
        </Field>
        <Field label="Name of who signed" htmlFor="consent-signer" required error={errors.signerName?.message}>
          <Input id="consent-signer" invalid={!!errors.signerName} {...register("signerName")} />
        </Field>
        {givenBy === "GUARDIAN" && (
          <>
            <Field label="Relation to the patient" htmlFor="consent-relation" required error={errors.signerRelation?.message}>
              <Select id="consent-relation" invalid={!!errors.signerRelation} {...register("signerRelation")}>
                <option value="">Choose</option>
                {CONSENT_RELATIONS.map((r) => (
                  <option key={r} value={r}>
                    {CONSENT_RELATION_LABELS[r]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Guardian's ID" htmlFor="consent-guardian-id-type">
              <Select id="consent-guardian-id-type" {...register("guardianIdType")}>
                <option value="">None</option>
                {ID_PROOF_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {ID_PROOF_LABELS[t]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="ID number" htmlFor="consent-guardian-id" hint="Stored encrypted; only the last 4 are shown" error={errors.guardianIdNumber?.message} className="sm:col-span-2">
              <Input id="consent-guardian-id" className="font-mono" invalid={!!errors.guardianIdNumber} {...register("guardianIdNumber")} />
            </Field>
          </>
        )}
        <Field label="Signed with" htmlFor="consent-signed-with" required hint="Thumb impression for those who cannot sign">
          <Select id="consent-signed-with" {...register("signedWith")}>
            <option value="SIGNATURE">Signature</option>
            <option value="THUMB_IMPRESSION">Left-thumb impression</option>
          </Select>
        </Field>
        <Field label="Place" htmlFor="consent-place" hint="Ward, OT, OPD">
          <Input id="consent-place" {...register("place")} />
        </Field>
        <Field label={signedWith === "THUMB_IMPRESSION" ? "Witness" : "Witness (optional)"} htmlFor="consent-witness" required={signedWith === "THUMB_IMPRESSION"} error={errors.witnessName?.message}>
          <Input id="consent-witness" invalid={!!errors.witnessName} {...register("witnessName")} />
        </Field>
        <Field label="Witness relation or role" htmlFor="consent-witness-relation" hint="Brother, staff nurse">
          <Input id="consent-witness-relation" {...register("witnessRelation")} />
        </Field>
        <div className="sm:col-span-2">
          <Field label={mark} htmlFor="consent-signature" error={errors.signaturePng?.message}>
            <Controller control={control} name="signaturePng" render={({ field }) => <SignaturePad label={mark} invalid={!!errors.signaturePng} onChange={field.onChange} />} />
          </Field>
        </div>
        <Field label="Or the signed paper form" htmlFor="consent-doc" hint="Upload it under Documents as a consent form first" error={errors.documentId?.message} className="sm:col-span-2">
          <Select id="consent-doc" invalid={!!errors.documentId} disabled={documents.isPending} {...register("documentId")}>
            <option value="">
              {documents.isPending ? "Checking uploaded forms…" : documents.isError ? "Uploaded forms could not load" : forms.length === 0 ? "No consent forms uploaded" : "None"}
            </option>
            {forms.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title}
              </option>
            ))}
          </Select>
        </Field>
        <div className="sm:col-span-2">
          <Checkbox id="consent-declaration" label={CONSENT_DECLARATION} {...register("declarationAccepted")} />
          {errors.declarationAccepted && (
            <p role="alert" className="mt-1 text-caption text-critical">
              {errors.declarationAccepted.message}
            </p>
          )}
        </div>
      </form>
    </Dialog>
  );
}

function WithdrawDialog({ patientId, consent, onClose }: { patientId: string; consent: Consent | null; onClose: () => void }) {
  const withdraw = useWithdrawConsent(patientId);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<z.input<typeof withdrawSchema>, unknown, z.output<typeof withdrawSchema>>({ resolver: zodResolver(withdrawSchema), defaultValues: { reason: "" } });
  const close = () => {
    reset();
    withdraw.reset();
    onClose();
  };
  const submit = handleSubmit(({ reason }) =>
    consent &&
    withdraw.mutate(
      { consentId: consent.id, reason, version: consent.version },
      {
        onSuccess: () => {
          close();
          toast("Withdrawal recorded");
        },
      },
    ),
  );
  return (
    <Dialog
      open={consent !== null}
      onClose={close}
      title={consent ? `Withdraw consent for ${CONSENT_TYPE_LABELS[consent.type].toLowerCase()}?` : ""}
      description="The consent stays on the record, marked withdrawn, with the reason and the time."
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Keep it
          </Button>
          <Button variant="danger" type="submit" form="withdraw-form" disabled={withdraw.isPending}>
            Record withdrawal
          </Button>
        </>
      }
    >
      <form id="withdraw-form" onSubmit={submit} noValidate className="flex flex-col gap-3">
        {withdraw.error && (
          <Alert tone="critical" title="Not recorded">
            {withdraw.error.message}
          </Alert>
        )}
        <Field label="Reason" htmlFor="withdraw-reason" required error={errors.reason?.message}>
          <Input id="withdraw-reason" invalid={!!errors.reason} {...register("reason")} />
        </Field>
      </form>
    </Dialog>
  );
}

// Patient record tab: consents given, how they were signed, and any withdrawal.
export function ConsentsTab({ patientId, patientName }: { patientId: string; patientName: string }) {
  const { hospital } = useSessionInfo();
  const canRecord = usePermission("patients.consents.record");
  const consents = useConsents(patientId);
  const [recording, setRecording] = useState(false);
  const [withdrawing, setWithdrawing] = useState<Consent | null>(null);

  const columns: Column<Consent>[] = [
    { key: "at", header: "Given", cell: (c) => <span className="font-mono text-label whitespace-nowrap">{formatDateTime(c.givenAt, hospital.timezone)}</span> },
    {
      key: "type",
      header: "Consent for",
      cell: (c) => (
        <span className="flex flex-col">
          <span className="font-medium">{CONSENT_TYPE_LABELS[c.type]}</span>
          {c.details && <span className="text-caption text-ink-muted">{c.details}</span>}
        </span>
      ),
    },
    {
      key: "signer",
      header: "Signed by",
      cell: (c) => (
        <span className="flex flex-col">
          <span>
            {c.signerName}
            {c.givenBy === "GUARDIAN" && c.signerRelation ? ` (${relationLabel(c.signerRelation)})` : ""}
            {c.signedWith === "THUMB_IMPRESSION" ? ", thumb impression" : ""}
          </span>
          <span className="text-caption text-ink-muted">
            {[c.witnessName && `Witness ${c.witnessName}`, c.language && `explained in ${c.language}`, c.interpreterName && `interpreter ${c.interpreterName}`, c.doctorName && `by ${c.doctorName}`].filter(Boolean).join(", ")}
          </span>
        </span>
      ),
    },
    {
      key: "proof",
      header: "Signature",
      cell: (c) => (
        <span className="flex flex-col gap-1">
          {c.hasSignature && (
            <a href={patientsApi.consentSignatureUrl(patientId, c.id)} target="_blank" rel="noreferrer" className="text-primary hover:underline">
              View signature
            </a>
          )}
          {c.document && <span className="text-label">Paper form: {c.document.title}</span>}
          <Link href={`/patients/${patientId}/consents/${c.id}/print`} className="text-primary hover:underline">
            Print form
          </Link>
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      cell: (c) =>
        c.status === "GIVEN" ? (
          <StatusPill tone="success">Given</StatusPill>
        ) : (
          <span className="flex flex-col items-start gap-1">
            <StatusPill tone="neutral">Withdrawn</StatusPill>
            <span className="text-caption text-ink-muted">
              {c.withdrawnAt ? formatDateTime(c.withdrawnAt, hospital.timezone) : ""}: {c.withdrawnReason}
            </span>
          </span>
        ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      {canRecord && (
        <div>
          <Button onClick={() => setRecording(true)}>
            <FileSignature size={18} aria-hidden /> Record consent
          </Button>
        </div>
      )}
      <DataTable
        caption="Consents"
        columns={columns}
        rows={consents.data}
        rowKey={(c) => c.id}
        loading={consents.isPending}
        error={consents.error?.message}
        emptyMessage="No consents recorded yet."
        actions={
          canRecord
            ? (c) =>
                c.status === "GIVEN" ? (
                  <Button variant="ghost" size="sm" onClick={() => setWithdrawing(c)}>
                    Withdraw
                  </Button>
                ) : null
            : undefined
        }
      />
      {canRecord && <RecordConsentDialog patientId={patientId} patientName={patientName} open={recording} onClose={() => setRecording(false)} />}
      <WithdrawDialog patientId={patientId} consent={withdrawing} onClose={() => setWithdrawing(null)} />
    </div>
  );
}
