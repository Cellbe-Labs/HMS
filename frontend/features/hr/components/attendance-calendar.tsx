"use client";

import { ChevronLeft, ChevronRight, Clock } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useState, type ReactNode } from "react";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { ContentSkeleton } from "@/shared/components/skeleton";
import { formatDay } from "@/shared/lib/format";
import { EASE_OUT } from "@/shared/lib/motion";
import type { Tone } from "@/shared/components/status-pill";
import { CORRECTION_KIND_LABELS, DAY_LABELS, DAY_TONES, type DayStatus, type HrAttendanceLocation, type HrMonthAttendance } from "../types";

type Day = HrMonthAttendance["days"][number];

// A wall-calendar month, Sunday first. Each worked or missed day is a tile on its status tone's
// soft background (DAY_TONES: present green, on duty teal, half day yellow, absent red, leave blue,
// off grey) with the status word, or on a phone its short mark (spelt out in the legend), so colour
// is never the only signal. Future days stay plain. Clicking a day opens its details under the grid.
const CELL: Record<Tone, string> = {
  success: "bg-success-soft border-success/40",
  warning: "bg-warning-soft border-warning/40",
  critical: "bg-critical-soft border-critical/40",
  info: "bg-info-soft border-info/40",
  primary: "bg-primary-soft border-primary/40",
  neutral: "bg-surface-sunken border-border",
};
const TEXT: Record<Tone, string> = { success: "text-success", warning: "text-warning", critical: "text-critical", info: "text-info", primary: "text-primary", neutral: "text-ink-muted" };
const SWATCH: Record<Tone, string> = { success: "bg-success", warning: "bg-warning", critical: "bg-critical", info: "bg-info", primary: "bg-primary", neutral: "bg-border-strong" };
const tone = (s: DayStatus): Tone => DAY_TONES[s];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
// The month summary tiles: the days that count, in the order staff read them.
const SUMMARY: DayStatus[] = ["PRESENT", "HALF_DAY", "ABSENT", "LEAVE", "ON_DUTY"];
// The legend: every status a day can show.
const LEGEND: DayStatus[] = ["PRESENT", "ON_DUTY", "HALF_DAY", "ABSENT", "LEAVE", "OFF"];
// The short mark a day shows on a phone, where the word does not fit.
export const DAY_MARKS: Record<DayStatus, string> = { PRESENT: "P", ON_DUTY: "OD", HALF_DAY: "H", ABSENT: "A", LEAVE: "L", OFF: "O" };

// "YYYY-MM" plus n months.
export function shiftMonth(month: string, n: number) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y!, m! - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

const monthTitle = (month: string) =>
  new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));

const clock = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone }).format(new Date(iso));

// Minutes between check-in and check-out; null while still checked in.
const workedMinutes = (d: Day) =>
  d.attendance?.checkOutAt ? Math.round((new Date(d.attendance.checkOutAt).getTime() - new Date(d.attendance.checkInAt).getTime()) / 60_000) : null;

export const formatHours = (minutes: number) => `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;

// "1.2 km" or "85 m".
export const distanceLabel = (meters: number) => (meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(1)} km`);

// Where a self check-in / check-out was done from: a word first (never colour alone), then the
// distance from the hospital and the GPS accuracy, in mono. The API stores a position only when
// it was inside the hospital's check-in radius, so a recorded one is always inside.
export function whereLabel(loc: HrAttendanceLocation) {
  return (
    <span className="flex flex-col">
      <span className="font-semibold">Inside hospital (GPS)</span>
      <span className="font-mono text-label text-ink-muted">
        {loc.distanceMeters !== null ? `${distanceLabel(loc.distanceMeters)} away` : "Distance unknown"}
        {loc.accuracyMeters !== null ? `, ±${Math.round(loc.accuracyMeters)} m` : ""}
      </span>
    </span>
  );
}

// Weeks of 7 cells; null = a day outside this month.
export function monthWeeks(month: string): (string | null)[][] {
  const [y, m] = month.split("-").map(Number);
  const first = new Date(Date.UTC(y!, m! - 1, 1));
  const count = new Date(Date.UTC(y!, m!, 0)).getUTCDate();
  const cells: (string | null)[] = Array.from({ length: first.getUTCDay() }, () => null);
  for (let d = 1; d <= count; d++) cells.push(`${month}-${String(d).padStart(2, "0")}`);
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

// Whether a day gets an event bar: anything but a plain day off with no duty.
const hasBar = (d: Day | undefined) => !!d && (d.status !== "OFF" || d.shifts.length > 0);

interface Props {
  month: string;
  onMonthChange: (month: string) => void;
  today: string;
  timeZone: string;
  data: HrMonthAttendance | undefined;
  loading: boolean;
  error?: string;
  // Offered in a day's details for an absent day, or one with no check-out: "Request on duty / correction".
  onRequestCorrection?: (date: string) => void;
  // Days that can still be asked for (today or recent); others get no button.
  canRequest?: (date: string) => boolean;
}

// A day that needs filling in: absent, or checked in without a check-out (and not today, still open).
export const needsCorrection = (d: Day, today: string) =>
  !d.correction && (d.status === "ABSENT" || (!!d.attendance && !d.attendance.checkOutAt && d.date < today));


export function AttendanceCalendar({ month, onMonthChange, today, timeZone, data, loading, error, onRequestCorrection, canRequest = () => true }: Props) {
  const reduce = useReducedMotion();
  const [picked, setPicked] = useState<string | null>(null);
  const byDate = new Map<string, Day>((data?.days ?? []).map((d) => [d.date, d]));
  const counts: Record<DayStatus, number> = data
    ? { PRESENT: data.summary.present, ON_DUTY: data.summary.onDuty ?? 0, HALF_DAY: data.summary.halfDay ?? 0, ABSENT: data.summary.absent, LEAVE: data.summary.onLeave, OFF: data.summary.off }
    : { PRESENT: 0, ON_DUTY: 0, HALF_DAY: 0, ABSENT: 0, LEAVE: 0, OFF: 0 };
  const totalMinutes = (data?.days ?? []).reduce((sum, d) => sum + (workedMinutes(d) ?? 0), 0);
  const thisMonth = today.slice(0, 7);
  const selected = picked?.startsWith(month) ? byDate.get(picked) : undefined;
  const go = (next: string) => {
    setPicked(null);
    onMonthChange(next);
  };

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" className="px-2" aria-label="Previous month" onClick={() => go(shiftMonth(month, -1))}>
            <ChevronLeft size={20} aria-hidden />
          </Button>
          <h3 className="min-w-40 text-center text-section-title" aria-live="polite">
            {monthTitle(month)}
          </h3>
          <Button variant="secondary" size="sm" className="px-2" aria-label="Next month" onClick={() => go(shiftMonth(month, 1))}>
            <ChevronRight size={20} aria-hidden />
          </Button>
        </div>
        <div className="flex items-center gap-3">
          {totalMinutes > 0 && (
            <p className="inline-flex items-center gap-1.5 text-label text-ink-muted">
              <Clock size={16} aria-hidden /> Worked <span className="font-mono font-semibold text-ink">{formatHours(totalMinutes)}</span>
            </p>
          )}
          <Button variant="ghost" size="sm" disabled={month === thisMonth} onClick={() => go(thisMonth)}>
            Go to this month
          </Button>
        </div>
      </div>

      <ul aria-label="Month summary" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {SUMMARY.map((s) => (
          <li key={s} data-tone={tone(s)} className="flex items-center justify-between gap-2 rounded-md border border-border bg-surface px-3 py-2">
            <span className="flex min-w-0 items-center gap-2 text-label font-medium text-ink-muted">
              <span aria-hidden className={`size-2.5 shrink-0 rounded-full ${SWATCH[tone(s)]}`} />
              <span className="truncate">{DAY_LABELS[s]}</span>
            </span>
            <span className={`font-mono text-section-title ${counts[s] > 0 ? TEXT[tone(s)] : "text-ink-muted"}`}>{counts[s]}</span>
          </li>
        ))}
      </ul>

      {error && (
        <Alert tone="critical" title="Attendance could not load">
          {error}
        </Alert>
      )}

      {loading ? (
        <ContentSkeleton />
      ) : (
        <motion.div
          key={month}
          initial={reduce ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, ease: EASE_OUT }}
          className="min-w-0"
        >
          <table className="w-full table-fixed border-separate border-spacing-0.5 sm:border-spacing-1">
            <caption className="sr-only">Attendance for {monthTitle(month)}. Choose a day to see its details.</caption>
            <thead>
              <tr>
                {WEEKDAYS.map((w, i) => (
                  <th key={w} scope="col" className={`pb-1 text-caption font-semibold tracking-[0.06em] uppercase ${i === 0 || i === 6 ? "text-ink-muted/80" : "text-ink-muted"}`}>
                    <abbr title={w} className="no-underline">
                      <span className="hidden sm:inline">{w.slice(0, 3)}</span>
                      <span className="sm:hidden">{w.slice(0, 1)}</span>
                    </abbr>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {monthWeeks(month).map((week, i) => (
                <tr key={i}>
                  {week.map((date, j) => {
                    if (!date) return <td key={j} className="h-14 sm:h-24" />;
                    const weekend = j === 0 || j === 6;
                    const day = byDate.get(date);
                    const status = day?.status ?? "OFF";
                    const isToday = date === today;
                    const future = date > today;
                    const isPicked = picked === date;
                    const a = day?.attendance;
                    const mins = day ? workedMinutes(day) : null;
                    const t = tone(status);
                    const tinted = hasBar(day) && !future;
                    const pending = day?.correction?.status === "PENDING";
                    return (
                      <td key={date} data-status={hasBar(day) ? status : undefined} className="h-14 p-0 align-top sm:h-24">
                        <button
                          type="button"
                          aria-pressed={isPicked}
                          aria-label={`${formatDay(date)}, ${hasBar(day) ? DAY_LABELS[status] : "No duty"}${pending ? ", request pending" : ""}${isToday ? ", today" : ""}`}
                          onClick={() => setPicked(isPicked ? null : date)}
                          className={`relative flex h-full w-full min-w-0 flex-col items-start gap-0.5 rounded-sm border p-1 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus sm:gap-1 sm:p-1.5 ${
                            tinted ? CELL[t] : weekend ? "border-border/60 bg-surface-sunken/50" : "border-border/60 bg-surface"
                          } ${isToday ? "ring-2 ring-primary ring-offset-1 ring-offset-surface" : ""} ${isPicked ? "border-primary bg-primary-soft" : "hover:border-border-strong"}`}
                        >
                          <span
                            className={`inline-flex size-5 items-center justify-center rounded-full font-mono text-caption sm:size-6 sm:text-label ${isToday ? "bg-primary font-semibold text-on-primary" : future ? "text-ink-muted" : "text-ink"}`}
                          >
                            {Number(date.slice(8))}
                          </span>
                          {hasBar(day) && (
                            <span className={`flex w-full min-w-0 flex-col ${TEXT[t]} ${future ? "opacity-70" : ""}`}>
                              <span aria-hidden className="text-caption font-semibold sm:hidden">
                                {DAY_MARKS[status]}
                              </span>
                              <span className="hidden truncate text-caption font-semibold sm:block">{day!.leaveType ?? DAY_LABELS[status]}</span>
                              {a ? (
                                <span className="hidden truncate font-mono text-caption text-ink-muted sm:block">
                                  {clock(a.checkInAt, timeZone)}–{a.checkOutAt ? clock(a.checkOutAt, timeZone) : "now"}
                                </span>
                              ) : (
                                day!.shifts.length > 0 && <span className="hidden truncate text-caption text-ink-muted sm:block">{day!.shifts.join(", ")}</span>
                              )}
                            </span>
                          )}
                          {pending && (
                            <>
                              <span aria-hidden className="absolute top-1 right-1 size-2 rounded-full bg-warning sm:hidden" />
                              <span aria-hidden className="mt-auto hidden max-w-full truncate rounded-pill border border-warning/40 bg-surface px-1.5 text-caption font-medium text-warning sm:block">
                                Request pending
                              </span>
                            </>
                          )}
                          {mins !== null && <span className="sr-only">{formatHours(mins)} worked</span>}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </motion.div>
      )}

      {/* The legend: every status as its colour, mark and word, and how today and a waiting request look. */}
      <ul aria-label="Legend" className="flex flex-wrap gap-x-4 gap-y-2 text-caption text-ink-muted">
        {LEGEND.map((s) => (
          <li key={s} data-tone={tone(s)} className="inline-flex items-center gap-1.5">
            <span aria-hidden className={`inline-flex h-5 min-w-5 items-center justify-center rounded-sm border px-1 font-semibold ${CELL[tone(s)]} ${TEXT[tone(s)]}`}>
              {DAY_MARKS[s]}
            </span>
            {DAY_LABELS[s]}
          </li>
        ))}
        <li className="inline-flex items-center gap-1.5">
          <span aria-hidden className="size-4 rounded-sm ring-2 ring-primary" />
          Today
        </li>
        <li className="inline-flex items-center gap-1.5">
          <span aria-hidden className="size-2 rounded-full bg-warning" />
          Request pending
        </li>
      </ul>

      <AnimatePresence initial={false}>
        {selected && (
          <motion.section
            key={selected.date}
            aria-label={`Details for ${formatDay(selected.date)}`}
            initial={reduce ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? undefined : { opacity: 0 }}
            transition={{ duration: 0.2, ease: EASE_OUT }}
            className="overflow-hidden rounded-md border border-border bg-surface"
          >
            <div className={`flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2 ${CELL[tone(selected.status)]}`}>
              <span className={`inline-flex items-center gap-2 font-semibold ${TEXT[tone(selected.status)]}`}>
                <span aria-hidden className={`size-2.5 rounded-full ${SWATCH[tone(selected.status)]}`} />
                {DAY_LABELS[selected.status]}
                {selected.leaveType ? `: ${selected.leaveType}` : ""}
              </span>
              <span className="text-label text-ink">{formatDay(selected.date)}</span>
            </div>
            <div className="grid grid-cols-2 gap-x-6 gap-y-3 p-4 sm:grid-cols-3 lg:grid-cols-4">
              <Detail label="Rostered">{selected.shifts.join(", ") || "No duty"}</Detail>
              <Detail label="Checked in" mono>
                {selected.attendance ? clock(selected.attendance.checkInAt, timeZone) : "—"}
              </Detail>
              <Detail label="Checked out" mono>
                {selected.attendance?.checkOutAt ? clock(selected.attendance.checkOutAt, timeZone) : selected.attendance ? "Still checked in" : "—"}
              </Detail>
              <Detail label="Worked" mono>
                {workedMinutes(selected) !== null ? formatHours(workedMinutes(selected)!) : "—"}
              </Detail>
              {selected.attendance?.source === "HR" && <Detail label="Marked by">HR</Detail>}
              {selected.attendance?.source === "REGULARISED" && <Detail label="Marked by">Approved request</Detail>}
              {selected.correction && (
                <Detail label="Request">
                  {CORRECTION_KIND_LABELS[selected.correction.kind]}, {selected.correction.status === "PENDING" ? "waiting for HR" : "approved"}
                </Detail>
              )}
              {selected.attendance?.source === "SELF" && !selected.attendance.checkInLocation && <Detail label="Checked in from">No location recorded</Detail>}
              {selected.attendance?.checkInLocation && <Detail label="Checked in from">{whereLabel(selected.attendance.checkInLocation)}</Detail>}
              {selected.attendance?.checkOutLocation && <Detail label="Checked out from">{whereLabel(selected.attendance.checkOutLocation)}</Detail>}
            </div>
            {onRequestCorrection && needsCorrection(selected, today) && canRequest(selected.date) && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-surface-sunken/50 px-4 py-3">
                <p className="text-label text-ink-muted">Did this day not record, or were you out on hospital work?</p>
                <Button size="sm" variant="secondary" onClick={() => onRequestCorrection(selected.date)}>
                  Request on duty / correction
                </Button>
              </div>
            )}
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  );
}

function Detail({ label, mono = false, children }: { label: string; mono?: boolean; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-label text-ink-muted">{label}</span>
      <span className={mono ? "font-mono" : ""}>{children}</span>
    </div>
  );
}
