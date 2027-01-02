"use client";

import { Bell, BellOff, Maximize } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { Button } from "@/shared/components/button";
import { ContentSkeleton } from "@/shared/components/skeleton";
import { ApiError } from "@/shared/lib/api-client";
import { EASE_OUT } from "@/shared/lib/motion";
import { useSessionInfo } from "@/shared/lib/session-context";
import { useQueueBoard } from "../hooks/use-appointments";
import type { QueueBoard } from "../types";
import { OPD_SESSION } from "./opd-session-pill";

type Column = QueueBoard["doctors"][number];
export interface DepartmentGroup {
  department: string;
  continued: boolean;
  doctors: Column[];
}

const OTHER_DEPARTMENT = "Other doctors";
const ROTATE_MS = 10_000;

// What the waiting room reads about the doctor's OPD (decision 0025). Plain words, no blame.
const TV_STATE: Record<Column["sessionStatus"], string> = {
  NOT_STARTED: "Not started",
  IN_PROGRESS: "Running",
  PAUSED: "Paused",
  ENDED: "Ended for today",
};
const pillTone: Record<string, string> = {
  primary: "bg-primary-soft text-primary",
  warning: "bg-warning-soft text-warning",
  neutral: "bg-surface-sunken text-ink-muted",
};

// Everything on the screen is sized in "u" (1% of the screen height, capped for portrait
// monitors), so a 1366x768 and a 1920x1080 TV show the same layout and the card count can be
// worked out without measuring the DOM.
const u = (n: number) => `calc(var(--u) * ${n})`;
const fs = (n: number): CSSProperties => ({ fontSize: u(n), lineHeight: 1.2 });
const CARD_U = 31;
const GAP_U = 2;
const HEADING_U = 5;
const CHROME_U = 22; // page padding, header, page indicator
const CARD_MIN_WIDTH_U = 40;

function subscribeResize(onChange: () => void) {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
}

function useScreen() {
  const size = useSyncExternalStore(subscribeResize, () => `${window.innerWidth}x${window.innerHeight}`, () => "1920x1080");
  const [width, height] = size.split("x").map(Number);
  const unit = Math.min(height / 100, 10.8);
  const cols = Math.max(1, Math.floor((width / unit - 6 + GAP_U) / (CARD_MIN_WIDTH_U + GAP_U)));
  return { unit, cols, availableU: height / unit - CHROME_U };
}

// Doctors grouped by department (A to Z, unnamed last); within one, doctors still seeing
// patients come before those whose OPD has ended.
export function groupByDepartment(doctors: Column[]): DepartmentGroup[] {
  const groups = new Map<string, Column[]>();
  for (const d of doctors) {
    const key = d.doctor.department ?? OTHER_DEPARTMENT;
    groups.set(key, [...(groups.get(key) ?? []), d]);
  }
  const ended = (d: Column) => (d.sessionStatus === "ENDED" ? 1 : 0);
  return [...groups]
    .sort(([a], [b]) => (a === OTHER_DEPARTMENT ? 1 : b === OTHER_DEPARTMENT ? -1 : a.localeCompare(b)))
    .map(([department, list]) => ({
      department,
      continued: false,
      doctors: list.sort((a, b) => ended(a) - ended(b) || a.doctor.name.localeCompare(b.doctor.name)),
    }));
}

// The TV shows only clinics that are running or have patients waiting or being seen.
export function onlyActive(doctors: Column[]): Column[] {
  return doctors.filter((d) => d.sessionStatus === "IN_PROGRESS" || d.waiting > 0 || d.now !== null);
}

// Splits the groups into screens that fit without scrolling. A department too big for one
// screen carries on to the next, headed "continued".
export function paginate(groups: DepartmentGroup[], cols: number, availableU: number): DepartmentGroup[][] {
  const pages: DepartmentGroup[][] = [];
  let page: DepartmentGroup[] = [];
  let used = 0;
  for (const group of groups) {
    let rest = group.doctors;
    let continued = false;
    while (rest.length) {
      // An empty screen always takes at least one row, so a tiny screen still moves on.
      const rows = Math.max(page.length ? 0 : 1, Math.floor((availableU - used - HEADING_U + GAP_U) / (CARD_U + GAP_U)));
      if (rows < 1) {
        pages.push(page);
        page = [];
        used = 0;
        continue;
      }
      const take = rest.slice(0, rows * cols);
      page.push({ department: group.department, continued, doctors: take });
      used += HEADING_U + Math.ceil(take.length / cols) * (CARD_U + GAP_U);
      rest = rest.slice(take.length);
      continued = true;
    }
  }
  if (page.length) pages.push(page);
  return pages;
}

// A soft two-note chime made in the browser (no audio file). Browsers only allow sound after a
// click, which is why the chime starts switched off and is switched on with a button.
function chime(context: AudioContext) {
  const now = context.currentTime;
  [880, 660].forEach((frequency, i) => {
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = "sine";
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, now + i * 0.35);
    gain.gain.exponentialRampToValueAtTime(0.25, now + i * 0.35 + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.35 + 0.6);
    osc.connect(gain).connect(context.destination);
    osc.start(now + i * 0.35);
    osc.stop(now + i * 0.35 + 0.65);
  });
}

const timeIn = (timeZone: string, at: Date | string) =>
  new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone }).format(new Date(at));

function useClock(timeZone: string) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const timer = setInterval(tick, 5_000);
    return () => clearInterval(timer);
  }, []);
  if (!now) return { time: "", day: "" };
  return {
    time: timeIn(timeZone, now),
    day: new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "short", year: "numeric", timeZone }).format(now),
  };
}

function Pill({ tone, children }: { tone: string; children: string }) {
  return (
    <span className={`inline-flex shrink-0 items-center gap-[0.5em] whitespace-nowrap rounded-pill px-[0.7em] py-[0.15em] font-medium ${pillTone[tone]}`} style={fs(1.9)}>
      <span aria-hidden className="size-[0.45em] rounded-full bg-current" />
      {children}
    </span>
  );
}

function NowServing({ column }: { column: Column }) {
  const reduce = useReducedMotion();
  const ended = column.sessionStatus === "ENDED";
  return (
    <div
      className={`flex min-w-0 flex-col rounded-md ${ended && !column.now ? "bg-surface-sunken text-ink-muted" : "bg-primary text-on-primary"}`}
      style={{ padding: u(1.5) }}
      aria-live="polite"
    >
      <p className="font-medium" style={fs(1.9)}>
        Now serving
      </p>
      <AnimatePresence initial={false}>
        {column.now ? (
          // A new token settles in once, calmly; nothing moves under reduced motion.
          <motion.div
            key={column.now.tokenNumber}
            initial={reduce ? false : { opacity: 0.3, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.4, ease: EASE_OUT }}
            className="min-w-0"
          >
            <p className="font-mono font-medium tabular-nums tracking-tight" style={{ fontSize: u(8.5), lineHeight: 1 }} aria-label={`Token ${column.now.tokenNumber}`}>
              {column.now.tokenNumber}
            </p>
            <p className="truncate" style={fs(2.2)}>
              {column.now.name}
            </p>
          </motion.div>
        ) : (
          <p className="mt-auto" style={fs(2.6)}>
            {ended ? "OPD has ended" : "Please wait to be called"}
          </p>
        )}
      </AnimatePresence>
    </div>
  );
}

function DoctorCard({ column }: { column: Column }) {
  const ended = column.sessionStatus === "ENDED";
  const delay = !ended && column.delayMinutes ? column.delayMinutes : null;
  return (
    <section
      aria-label={column.doctor.name}
      className="flex min-w-0 flex-col overflow-hidden rounded-md border border-border bg-surface"
      style={{ height: u(CARD_U), padding: u(2), gap: u(1) }}
    >
      <header className="flex items-baseline justify-between" style={{ gap: u(1.5) }}>
        <h3 className="min-w-0 truncate font-semibold" style={fs(2.8)} title={column.doctor.name}>
          {column.doctor.name}
        </h3>
        {column.room && (
          <p className="shrink-0 text-ink-muted" style={fs(2)}>
            Room <span className="font-mono font-medium text-ink">{column.room}</span>
          </p>
        )}
      </header>
      <div className="flex min-w-0 items-center" style={{ gap: u(1) }}>
        <Pill tone={OPD_SESSION[column.sessionStatus].tone}>{TV_STATE[column.sessionStatus]}</Pill>
        {delay && <Pill tone="warning">{`Delayed by ${delay} min`}</Pill>}
        {delay && column.delayReason && (
          <span className="min-w-0 truncate text-ink-muted" style={fs(1.9)} title={column.delayReason}>
            {column.delayReason}
          </span>
        )}
      </div>
      <div className="grid min-h-0 flex-1" style={{ gridTemplateColumns: `minmax(0, 0.9fr) minmax(0, 1fr)`, gap: u(2), marginTop: u(0.5) }}>
        <NowServing column={column} />
        <div className="flex min-w-0 flex-col">
          <p className="font-medium text-ink-muted" style={fs(1.9)}>
            Next
          </p>
          {column.next.length === 0 ? (
            <p className="text-ink-muted" style={{ ...fs(2.2), marginTop: u(0.5) }}>
              Nobody waiting
            </p>
          ) : (
            <ol className="flex flex-col divide-y divide-border">
              {column.next.map((n) => (
                <li key={n.tokenNumber} className="flex min-w-0 items-baseline" style={{ gap: u(1.5), paddingBlock: u(0.5) }}>
                  <span className="shrink-0 font-mono font-medium tabular-nums" style={{ fontSize: u(3), lineHeight: 1, minWidth: "3ch" }}>
                    {n.tokenNumber}
                  </span>
                  <span className="min-w-0 truncate" style={fs(2.2)}>
                    {n.name}
                  </span>
                </li>
              ))}
            </ol>
          )}
          <p className="mt-auto text-ink-muted" style={fs(2)}>
            <span className="font-mono font-medium text-ink">{column.waiting}</span> waiting
          </p>
        </div>
      </div>
    </section>
  );
}

function DepartmentSection({ group, cols }: { group: DepartmentGroup; cols: number }) {
  return (
    <section aria-label={group.department}>
      <h2 className="truncate font-semibold text-ink-muted" style={{ ...fs(2.6), height: u(HEADING_U - GAP_U), display: "flex", alignItems: "center" }}>
        {group.department}
        {group.continued && <span className="font-normal">&nbsp;(continued)</span>}
      </h2>
      <div className="grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: u(GAP_U), marginTop: u(GAP_U) }}>
        {group.doctors.map((d) => (
          <DoctorCard key={d.doctor.id} column={d} />
        ))}
      </div>
    </section>
  );
}

// The waiting-room TV: doctors grouped by department, each with the token being seen now and
// the next three. First names and last initials only. Refreshes every 10 seconds and, if a
// refresh fails, keeps the last board with the time it was fetched; chimes when a token is called.
export function QueueDisplay({ doctorId, departmentId }: { doctorId?: string; departmentId?: string }) {
  const { hospital } = useSessionInfo();
  const board = useQueueBoard({ doctorId, departmentId });
  const clock = useClock(hospital.timezone);
  const screen = useScreen();
  const reduce = useReducedMotion();
  const [sound, setSound] = useState(false);
  const [page, setPage] = useState(0);
  const audio = useRef<AudioContext | null>(null);
  const lastTokens = useRef<Map<string, number | null> | null>(null);

  // Chime when any doctor's "now" token changes (not on the first load).
  useEffect(() => {
    const doctors = board.data?.doctors;
    if (!doctors) return;
    const current = new Map(doctors.map((d) => [d.doctor.id, d.now?.tokenNumber ?? null]));
    const before = lastTokens.current;
    lastTokens.current = current;
    if (!before || !sound || !audio.current) return;
    const called = [...current].some(([id, token]) => token !== null && before.get(id) !== token);
    if (called) chime(audio.current);
  }, [board.data, sound]);

  const groups = groupByDepartment(onlyActive(board.data?.doctors ?? []));
  // Under reduced motion nothing rotates: everything is on one long page that scrolls.
  const pages = reduce ? [groups] : paginate(groups, screen.cols, screen.availableU);
  const pageCount = pages.length;
  const shown = pages[page % Math.max(pageCount, 1)] ?? [];

  useEffect(() => {
    if (reduce || pageCount < 2) return;
    const timer = setInterval(() => setPage((p) => (p + 1) % pageCount), ROTATE_MS);
    return () => clearInterval(timer);
  }, [reduce, pageCount]);

  const toggleSound = () => {
    if (!sound) {
      audio.current ??= new AudioContext();
      void audio.current.resume();
      chime(audio.current);
    }
    setSound(!sound);
  };

  // An unattended screen never bounces to the login page: it keeps the last board, says quietly
  // when that was, and carries on polling until the server answers again.
  const loggedOut = board.error instanceof ApiError && board.error.status === 401;
  const updated = board.data ? timeIn(hospital.timezone, board.data.updatedAt) : null;
  const status = !board.isError
    ? updated && `Last updated ${updated}`
    : `${loggedOut ? "This screen needs logging in again." : "Not updating, trying again."}${updated ? ` Last updated ${updated}` : ""}`;

  return (
    <div
      className={`flex flex-col bg-ground text-ink ${reduce ? "min-h-screen" : "h-screen overflow-hidden"}`}
      style={{ "--u": `${screen.unit}px`, padding: `${u(3)} ${u(3)}`, gap: u(2) } as CSSProperties}
    >
      <header className="flex shrink-0 items-center justify-between border-b border-border" style={{ height: u(9), gap: u(2), paddingBottom: u(1) }}>
        <div className="min-w-0">
          <h1 className="truncate font-semibold" style={fs(3.2)}>
            {board.data?.hospitalName ?? hospital.name}
          </h1>
          <p className="truncate text-ink-muted" style={fs(1.9)}>
            Outpatient queue. Please have your token ready.
          </p>
        </div>
        <div className="flex shrink-0 items-center" style={{ gap: u(2.5) }}>
          {status && (
            <p className="text-right text-ink-muted" style={fs(1.6)} role="status">
              {status}
            </p>
          )}
          <div className="text-right">
            <p className="font-mono font-medium tabular-nums" style={{ fontSize: u(4.4), lineHeight: 1 }}>
              {clock.time}
            </p>
            <p className="text-ink-muted" style={fs(1.7)}>
              {clock.day}
            </p>
          </div>
          {/* Controls for whoever sets the screen up; small, out of the way. */}
          <div className="flex flex-col gap-1 print:hidden">
            <Button variant="ghost" size="sm" onClick={toggleSound} aria-pressed={sound}>
              {sound ? <Bell size={16} aria-hidden /> : <BellOff size={16} aria-hidden />} {sound ? "Chime on" : "Chime off"}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => void document.documentElement.requestFullscreen?.().catch(() => {})}>
              <Maximize size={16} aria-hidden /> Full screen
            </Button>
          </div>
        </div>
      </header>

      {board.isPending ? (
        <ContentSkeleton />
      ) : !board.data ? (
        <div className="grid flex-1 place-items-center">
          <p className="text-ink-muted" style={fs(3)}>
            The queue will show here as soon as the screen reaches the server.
          </p>
        </div>
      ) : groups.length === 0 ? (
        <div className="grid flex-1 place-items-center">
          <p className="text-ink-muted" style={fs(3)}>
            No doctors are seeing patients right now.
          </p>
        </div>
      ) : (
        <main className="flex min-h-0 flex-1 flex-col" style={{ gap: u(GAP_U) }}>
          {shown.map((group) => (
            <DepartmentSection key={`${group.department}-${group.continued}-${group.doctors[0]?.doctor.id}`} group={group} cols={screen.cols} />
          ))}
        </main>
      )}

      {pageCount > 1 && (
        <footer className="flex shrink-0 items-center justify-center text-ink-muted" style={{ ...fs(1.8), gap: u(1.5) }}>
          <span aria-hidden className="flex" style={{ gap: u(0.8) }}>
            {pages.map((_, i) => (
              <span key={i} className={`rounded-full ${i === page % pageCount ? "bg-primary" : "bg-border-strong"}`} style={{ width: u(1.2), height: u(1.2) }} />
            ))}
          </span>
          Page {(page % pageCount) + 1} of {pageCount}
        </footer>
      )}
    </div>
  );
}
