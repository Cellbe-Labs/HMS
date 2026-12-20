"use client";

import { useHospital } from "@/features/settings";
import { Alert } from "@/shared/components/alert";
import { PrintLayout } from "@/shared/components/print-layout";
import { PageSkeleton } from "@/shared/components/skeleton";
import { formatAge, formatDateTime } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { patientsApi } from "../api/patients-api";
import { CONSENT_BODY, CONSENT_DECLARATION, relationLabel } from "../consent-text";
import { useConsents, usePatient } from "../hooks/use-patients";
import { GENDER_LABELS, ID_PROOF_LABELS } from "../labels";
import { CONSENT_TYPE_LABELS } from "../types";

function SignBlock({ title, name, lines }: { title: string; name: string | null; lines: (string | null | false)[] }) {
  return (
    <div className="flex flex-col gap-1 text-[9.5pt]">
      <div className="h-[18mm] border-b border-ink" />
      <div className="font-semibold">{title}</div>
      <div>Name: {name ?? "________________"}</div>
      {lines.filter(Boolean).map((l) => (
        <div key={l as string}>{l}</div>
      ))}
    </div>
  );
}

// The consent form on A4, in the Indian hospital format: hospital header, patient details, the
// consent text, the declaration, and sign blocks for the patient or guardian, witness and doctor.
export function ConsentPrintPage({ patientId, consentId }: { patientId: string; consentId: string }) {
  const { hospital: session } = useSessionInfo();
  const hospital = useHospital();
  const patient = usePatient(patientId);
  const consents = useConsents(patientId);

  if (hospital.isPending || patient.isPending || consents.isPending) return <PageSkeleton />;
  const c = consents.data?.find((x) => x.id === consentId);
  if (hospital.isError || patient.isError || consents.isError || !c) {
    return (
      <Alert tone="warning" title="Nothing to print">
        The consent could not load. Go back to the patient and try again.
      </Alert>
    );
  }
  const p = patient.data;
  const tz = session.timezone;
  const signer = c.givenBy === "GUARDIAN" ? "Guardian / legal representative" : "Patient";
  const rows: [string, string | null][] = [
    ["Procedure / treatment", c.details],
    ["Nature of the procedure", c.nature],
    ["Risks and complications", c.risks],
    ["Alternatives", c.alternatives],
    ["Expected benefits", c.benefits],
  ];

  return (
    <PrintLayout hospital={hospital.data} title={`Consent: ${CONSENT_TYPE_LABELS[c.type]}`} backHref={`/patients/${patientId}`} backLabel="Back to patient">
      {c.status === "WITHDRAWN" && (
        <div className="mb-3">
          <Alert tone="warning" title="Withdrawn">
            Withdrawn {formatDateTime(c.withdrawnAt, tz)}: {c.withdrawnReason}
          </Alert>
        </div>
      )}
      <div className="flex flex-col gap-4 text-[10.5pt] leading-relaxed">
        <dl className="grid grid-cols-[30mm_1fr_22mm_1fr] gap-x-3 gap-y-1 border border-ink p-2 text-[9.5pt]">
          <dt>Patient</dt>
          <dd className="font-semibold">{p.fullName}</dd>
          <dt>MRN</dt>
          <dd className="font-mono">{p.mrn}</dd>
          <dt>Age / Sex</dt>
          <dd>
            {formatAge(p.dateOfBirth)} / {GENDER_LABELS[p.gender]}
          </dd>
          <dt>Date, time</dt>
          <dd className="font-mono">{formatDateTime(c.givenAt, tz)}</dd>
          <dt>Place</dt>
          <dd>{c.place ?? "________________"}</dd>
          <dt>Language</dt>
          <dd>
            {c.language ?? "________________"}
            {c.interpreterName && `, through interpreter ${c.interpreterName}`}
          </dd>
        </dl>

        <p>
          I, <span className="font-semibold">{c.signerName}</span>
          {c.givenBy === "GUARDIAN" && c.signerRelation ? `, ${relationLabel(c.signerRelation).toLowerCase()} of the patient ${p.fullName},` : ","} {CONSENT_BODY[c.type].charAt(0).toLowerCase()}
          {CONSENT_BODY[c.type].slice(1)}
        </p>

        <dl className="grid grid-cols-[45mm_1fr] gap-x-4 gap-y-1">
          {rows
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="font-semibold">{k}</dt>
                <dd className="whitespace-pre-line">{v}</dd>
              </div>
            ))}
        </dl>

        <p className="border-l-2 border-ink pl-3 italic">{CONSENT_DECLARATION}</p>

        <div className="mt-4 grid grid-cols-3 gap-6">
          <div className="flex flex-col gap-1">
            {c.hasSignature ? (
              // eslint-disable-next-line @next/next/no-img-element -- served by the API with the session cookie; opening it is audited
              <img src={patientsApi.consentSignatureUrl(patientId, c.id)} alt={`${c.signedWith === "THUMB_IMPRESSION" ? "Thumb impression" : "Signature"} of ${c.signerName}`} className="h-[18mm] object-contain object-left" />
            ) : null}
            <SignBlock
              title={`${c.signedWith === "THUMB_IMPRESSION" ? "Left-thumb impression" : "Signature"} of ${signer.toLowerCase()}`}
              name={c.signerName}
              lines={[
                c.givenBy === "GUARDIAN" && c.signerRelation && `Relation: ${relationLabel(c.signerRelation)}`,
                c.guardianIdProof && `ID: ${ID_PROOF_LABELS[c.guardianIdProof.type]} ending ${c.guardianIdProof.last4}`,
              ]}
            />
          </div>
          <SignBlock title="Signature of witness" name={c.witnessName} lines={[c.witnessRelation && `Relation / role: ${c.witnessRelation}`]} />
          <SignBlock title="Signature of doctor who explained" name={c.doctorName} lines={[`Reg. no.: ${c.doctorRegistrationNumber ?? "________"}`]} />
        </div>
        {c.interpreterName && (
          <div className="w-1/3">
            <SignBlock title="Signature of interpreter" name={c.interpreterName} lines={[c.language && `Explained in ${c.language}`]} />
          </div>
        )}
      </div>
    </PrintLayout>
  );
}
