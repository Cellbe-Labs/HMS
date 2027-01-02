"use client";

import Link from "next/link";
import { useEffect } from "react";
import type { ClinicalEpisode, ClinicalEpisodeSourceProps } from "@/features/emr";
import { usePermission } from "@/shared/hooks/use-permission";
import { formatDate } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { SkeletonList } from "@/shared/components/skeleton";
import { useOpdVisit, useOpdVisits } from "../hooks/use-opd";
import { OPD_STATUS, VISIT_TYPE_LABELS } from "../types";

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[9rem_1fr]">
      <dt className="text-label text-ink-muted">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

// What the doctor wrote in one visit, loaded when its card is opened.
function VisitDetail({ id }: { id: string }) {
  const { hospital } = useSessionInfo();
  const visit = useOpdVisit(id);
  if (visit.isPending) return <SkeletonList rows={3} label="Loading the visit…" />;
  if (visit.isError) return <p className="text-ink-muted">The visit could not load. {visit.error.message}</p>;
  const v = visit.data;
  return (
    <div className="flex flex-col gap-4">
      <dl className="flex flex-col gap-2">
        <Line label="Doctor">
          {v.doctor.name ?? "—"}
          {v.doctorDetails.specialty ? <span className="text-ink-muted"> · {v.doctorDetails.specialty}</span> : null}
        </Line>
        <Line label="Complaints">{v.complaints || "—"}</Line>
        <Line label="Examination">{v.examination || "—"}</Line>
        <Line label="Diagnosis">
          {v.diagnosis || "—"}
          {v.icd10Code ? <span className="ml-2 font-mono text-label text-ink-muted">{v.icd10Code}</span> : null}
        </Line>
        <Line label="Advice">{v.advice || "—"}</Line>
        {v.followUpDate && <Line label="Follow-up">{formatDate(v.followUpDate, hospital.timezone)}</Line>}
        {v.admissionAdvised && <Line label="Admission advised">{v.admissionReason || "Yes"}</Line>}
        {v.referredToDoctor && <Line label="Referred to">{v.referredToDoctor.name}{v.referralNote ? ` · ${v.referralNote}` : ""}</Line>}
      </dl>
      <section aria-label="Medicines prescribed">
        <h3 className="mb-1 text-label font-semibold">Medicines prescribed</h3>
        {v.medicines.length === 0 ? (
          <p className="text-label text-ink-muted">No medicines were prescribed.</p>
        ) : (
          <ul className="divide-y divide-border rounded-sm border border-border">
            {v.medicines.map((m) => (
              <li key={m.id} className="px-3 py-2">
                <span className="font-medium">{m.medicine}</span>
                <span className="text-ink-muted"> · {m.dose} · {m.frequency} · {m.duration}</span>
                {m.instructions && <span className="block text-label text-ink-muted">{m.instructions}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-label="Tests and services ordered">
        <h3 className="mb-1 text-label font-semibold">Tests and services ordered</h3>
        {v.orders.length === 0 ? (
          <p className="text-label text-ink-muted">Nothing was ordered.</p>
        ) : (
          <ul className="divide-y divide-border rounded-sm border border-border">
            {v.orders.map((o) => (
              <li key={o.id} className="px-3 py-2">
                {o.name}
                <span className="ml-2 font-mono text-label text-ink-muted">{o.code}</span>
                {o.note && <span className="block text-label text-ink-muted">{o.note}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
      <Link href={`/opd/visits/${v.id}`} className="text-label font-semibold text-primary hover:underline">
        Open the full visit
      </Link>
    </div>
  );
}

// The patient's OPD visits as episodes on the Clinical record tab (passed in by the patient page).
export function OpdClinicalSource({ patientId, onEpisodes }: ClinicalEpisodeSourceProps) {
  const allowed = usePermission("opd.visits.list");
  const visits = useOpdVisits({ page: 1, pageSize: 50, patientId, sort: "-startedAt" }, { enabled: allowed });
  const data = visits.data?.data;
  useEffect(() => {
    if (!allowed) {
      onEpisodes([]);
      return;
    }
    onEpisodes(
      data
        ? data.map(
            (v): ClinicalEpisode => ({
              kind: "OPD",
              id: v.id,
              at: v.startedAt,
              title: v.visitNumber,
              summary: `${v.doctor.name ?? "Doctor not set"} · ${VISIT_TYPE_LABELS[v.visitType]}${v.orderCount > 0 ? ` · ${v.orderCount} ordered` : ""}`,
              status: OPD_STATUS[v.status],
              href: `/opd/visits/${v.id}`,
              detail: <VisitDetail id={v.id} />,
            }),
          )
        : null,
    );
  }, [allowed, data, onEpisodes]);
  return null;
}
