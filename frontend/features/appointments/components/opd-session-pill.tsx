import { StatusPill, type Tone } from "@/shared/components/status-pill";
import type { OpdSessionStatus } from "../types";

// The doctor's OPD today (decision 0025): a word and a tone, never colour alone, and never
// critical red: a late or paused OPD is something to tell patients, not a danger.
export const OPD_SESSION: Record<OpdSessionStatus, { label: string; tone: Tone }> = {
  NOT_STARTED: { label: "OPD not started", tone: "neutral" },
  IN_PROGRESS: { label: "OPD running", tone: "primary" },
  PAUSED: { label: "OPD paused", tone: "warning" },
  ENDED: { label: "OPD ended", tone: "neutral" },
};

export function OpdSessionPill({ status }: { status: OpdSessionStatus | undefined }) {
  if (!status) return null;
  const { label, tone } = OPD_SESSION[status];
  return <StatusPill tone={tone}>{label}</StatusPill>;
}

// "Running 20 min late: In surgery". Null when no delay is announced.
export function delayLine(d: { delayMinutes: number | null; delayReason: string | null }) {
  if (!d.delayMinutes) return null;
  return `Running ${d.delayMinutes} min late${d.delayReason ? `: ${d.delayReason}` : ""}`;
}

export function DelayNotice({ delayMinutes, delayReason }: { delayMinutes: number | null; delayReason: string | null }) {
  const line = delayLine({ delayMinutes, delayReason });
  if (!line) return null;
  return <StatusPill tone="warning">{line}</StatusPill>;
}
