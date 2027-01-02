"use client";

import Link from "next/link";
import { useEffect } from "react";
import type { ClinicalEpisode, ClinicalEpisodeSourceProps } from "@/features/emr";
import { SkeletonList } from "@/shared/components/skeleton";
import { usePermission } from "@/shared/hooks/use-permission";
import { formatDate, formatDateTime } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { useAdmission, useAdmissionMedications, useAdmissionNotes, useAdmissions } from "../hooks/use-ipd";

const NOTE_KIND = { ROUND: "Doctor round", PROGRESS: "Progress note", NURSING: "Nursing note" } as const;

function Block({ title, empty, children }: { title: string; empty: string | null; children: React.ReactNode }) {
  return (
    <section aria-label={title}>
      <h3 className="mb-1 text-label font-semibold">{title}</h3>
      {empty ? <p className="text-label text-ink-muted">{empty}</p> : children}
    </section>
  );
}

// Everything recorded during one stay: the discharge summary, the doctor's rounds and nursing
// notes, and the medicines ordered. Loaded when the card is opened. The lab and imaging done
// during the stay are on their own tabs; the stay page has the full record.
function StayDetail({ id, canClinical }: { id: string; canClinical: boolean }) {
  const { hospital } = useSessionInfo();
  const { admission, loading } = useAdmission(id);
  const { notes } = useAdmissionNotes(canClinical ? id : "");
  const { medications } = useAdmissionMedications(canClinical ? id : "");
  if (loading || !admission) return <SkeletonList rows={3} label="Loading the stay…" />;
  const summary = admission.dischargeSummary;
  const live = notes.filter((n) => !n.isEnteredInError);
  return (
    <div className="flex flex-col gap-4">
      <p className="text-label text-ink-muted">
        {admission.wardName}, bed {admission.bedCode} · admitted {formatDateTime(admission.admittedAt, hospital.timezone)}
        {admission.dischargedAt ? ` · discharged ${formatDateTime(admission.dischargedAt, hospital.timezone)}` : " · still admitted"}
      </p>
      <p>
        <span className="text-label text-ink-muted">Reason: </span>
        {admission.reason}
      </p>
      {summary && (
        <Block title="Discharge summary" empty={null}>
          <dl className="flex flex-col gap-2 rounded-sm border border-border p-3">
            <div><dt className="text-label text-ink-muted">Final diagnosis</dt><dd>{summary.finalDiagnosis}</dd></div>
            <div><dt className="text-label text-ink-muted">Treatment given</dt><dd>{summary.treatmentGiven}</dd></div>
            <div><dt className="text-label text-ink-muted">Condition at discharge</dt><dd>{summary.conditionAtDischarge}</dd></div>
            {summary.medicinesAdvice && <div><dt className="text-label text-ink-muted">Medicines to take home</dt><dd>{summary.medicinesAdvice}</dd></div>}
            {summary.followUpAdvice && <div><dt className="text-label text-ink-muted">Follow-up</dt><dd>{summary.followUpAdvice}</dd></div>}
            <div className="text-caption text-ink-muted">Signed by {summary.signedByName}, {formatDate(summary.signedAt, hospital.timezone)}</div>
          </dl>
        </Block>
      )}
      {canClinical && (
        <>
          <Block title="Medicines ordered in the ward" empty={medications.length === 0 ? "No medicines were ordered." : null}>
            <ul className="divide-y divide-border rounded-sm border border-border">
              {medications.map((m) => (
                <li key={m.id} className="px-3 py-2">
                  <span className="font-medium">{m.medicine}</span>
                  <span className="text-ink-muted"> · {m.dose} · {m.route} · {m.frequency}</span>
                  <span className="block text-label text-ink-muted">
                    From {formatDate(m.startDate, hospital.timezone)}{m.isStopped ? `, stopped${m.stopReason ? `: ${m.stopReason}` : ""}` : ""} · ordered by {m.orderedByName}
                  </span>
                </li>
              ))}
            </ul>
          </Block>
          <Block title="Rounds and notes" empty={live.length === 0 ? "No notes were written." : null}>
            <ul className="divide-y divide-border rounded-sm border border-border">
              {live.map((n) => (
                <li key={n.id} className="px-3 py-2">
                  <span className="text-label font-semibold">{NOTE_KIND[n.kind]}</span>
                  <span className="ml-2 font-mono text-caption text-ink-muted">{formatDateTime(n.createdAt, hospital.timezone)} · {n.authorName}</span>
                  <span className="block whitespace-pre-wrap">{n.note}</span>
                </li>
              ))}
            </ul>
          </Block>
        </>
      )}
      <Link href={`/ipd/${admission.id}`} className="text-label font-semibold text-primary hover:underline">
        Open the full stay (tests, orders, bill)
      </Link>
    </div>
  );
}

function Stays({ patientId, onEpisodes, canClinical }: ClinicalEpisodeSourceProps & { canClinical: boolean }) {
  const { admissions, loading } = useAdmissions({ patientId, pageSize: 50 });
  useEffect(() => {
    onEpisodes(
      loading
        ? null
        : admissions.map(
            (a): ClinicalEpisode => ({
              kind: "ADMISSION",
              id: a.id,
              at: a.admittedAt,
              title: a.admissionNumber,
              summary: `${a.admittingDoctorName} · ${a.wardName}, bed ${a.bedCode} · ${a.reason}`,
              status: a.status === "ADMITTED" ? { label: "Admitted now", tone: "info" } : { label: "Discharged", tone: "success" },
              href: `/ipd/${a.id}`,
              detail: <StayDetail id={a.id} canClinical={canClinical} />,
            }),
          ),
    );
  }, [admissions, loading, canClinical, onEpisodes]);
  return null;
}

// The patient's stays as episodes on the Clinical record tab (passed in by the patient page).
export function IpdClinicalSource(props: ClinicalEpisodeSourceProps) {
  const canClinical = usePermission("ipd.clinical.read");
  const canRead = usePermission("ipd.read");
  const canList = usePermission("ipd.list.read");
  const allowed = canRead || canList;
  useEffect(() => {
    if (!allowed) props.onEpisodes([]);
  }, [allowed, props]);
  return allowed ? <Stays {...props} canClinical={canClinical} /> : null;
}
