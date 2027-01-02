"use client";

import { BedDouble, ChevronDown, ChevronRight, Stethoscope } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Alert } from "@/shared/components/alert";
import { SkeletonList } from "@/shared/components/skeleton";
import { StatusPill, type Tone } from "@/shared/components/status-pill";
import { formatDate } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";

// One stay or one visit, as the page hands it over: the feature that owns the records loads
// them and reports the episodes (null while loading). The emr feature never imports them.
export interface ClinicalEpisode {
  kind: "OPD" | "ADMISSION";
  id: string;
  // Sort key: when it began.
  at: string;
  // "OPD 2 Jan 2027" or "IPD-2027-000003".
  title: string;
  // Doctor, ward, diagnosis: one line under the title.
  summary: string;
  status: { label: string; tone: Tone };
  // The visit or stay page: clicking the card opens it.
  href: string;
  // Everything recorded in it, loaded only once the card is opened.
  detail: ReactNode;
}

export interface ClinicalEpisodeSourceProps {
  patientId: string;
  onEpisodes: (episodes: ClinicalEpisode[] | null) => void;
}
export type ClinicalEpisodeSource = React.ComponentType<ClinicalEpisodeSourceProps>;

function Episode({ episode, open, onToggle, timezone }: { episode: ClinicalEpisode; open: boolean; onToggle: () => void; timezone: string }) {
  const Icon = episode.kind === "ADMISSION" ? BedDouble : Stethoscope;
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <li className="rounded-md border border-border bg-surface">
      <div className="flex items-start gap-1 rounded-md hover:bg-surface-sunken">
        <Link href={episode.href} className="flex min-w-0 flex-1 items-start gap-3 rounded-md px-4 py-3 text-left">
          <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-pill bg-primary-soft text-primary">
            <Icon size={18} aria-hidden />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{episode.kind === "ADMISSION" ? "Admission" : "Visit"}</span>
              <span className="font-mono text-label text-ink-muted">{episode.title}</span>
              <StatusPill tone={episode.status.tone}>{episode.status.label}</StatusPill>
            </span>
            <span className="text-label text-ink-muted">{formatDate(episode.at, timezone)} · {episode.summary}</span>
          </span>
        </Link>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-label={open ? "Hide the details" : "Show the details"}
          title={open ? "Hide the details" : "Show the details"}
          className="mt-2 mr-2 grid size-8 shrink-0 place-items-center rounded-sm text-ink-muted hover:bg-surface hover:text-ink"
        >
          <Chevron size={18} aria-hidden />
        </button>
      </div>
      {open && <div className="border-t border-border px-4 py-4">{episode.detail}</div>}
    </li>
  );
}

// The patient's record grouped by what happened: each OPD visit and each stay is one card, and
// opening it shows the doctor, the diagnosis, the medicines, the tests and what was done.
export function ClinicalRecordTab({ patientId, sources }: { patientId: string; sources: ClinicalEpisodeSource[] }) {
  const { hospital } = useSessionInfo();
  const [reported, setReported] = useState<Record<number, ClinicalEpisode[] | null>>({});
  const [openId, setOpenId] = useState<string | null>(null);

  const waiting = sources.some((_, i) => reported[i] === undefined || reported[i] === null);
  const episodes = Object.values(reported)
    .flatMap((e) => e ?? [])
    .sort((a, b) => b.at.localeCompare(a.at));
  // The newest episode opens by itself, so a doctor sees the latest at once.
  const opened = openId ?? episodes[0]?.id ?? null;

  return (
    <div className="flex flex-col gap-3">
      {sources.map((Source, i) => (
        <Source key={i} patientId={patientId} onEpisodes={(e) => setReported((all) => (all[i] === e ? all : { ...all, [i]: e }))} />
      ))}
      <p className="text-label text-ink-muted">Each visit and each stay in the hospital, newest first. Open one to see what was done.</p>
      {waiting && episodes.length === 0 ? (
        <SkeletonList rows={3} label="Loading the clinical record…" />
      ) : episodes.length === 0 ? (
        <Alert tone="info" title="No visits or stays yet">
          Consultations and admissions appear here once they are recorded.
        </Alert>
      ) : (
        <ol className="flex flex-col gap-3">
          {episodes.map((episode) => (
            <Episode
              key={`${episode.kind}-${episode.id}`}
              episode={episode}
              open={opened === episode.id}
              onToggle={() => setOpenId(opened === episode.id ? "" : episode.id)}
              timezone={hospital.timezone}
            />
          ))}
        </ol>
      )}
    </div>
  );
}
