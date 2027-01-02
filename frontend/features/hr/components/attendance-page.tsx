"use client";

import { CalendarDays, CheckCircle2, LogIn, LogOut, MapPin } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useState, type ReactNode } from "react";
import { Alert } from "@/shared/components/alert";
import { BackButton } from "@/shared/components/back-button";
import { Button } from "@/shared/components/button";
import { Card } from "@/shared/components/card";
import { Field } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { Tabs } from "@/shared/components/tabs";
import { usePermission } from "@/shared/hooks/use-permission";
import { ApiError } from "@/shared/lib/api-client";
import { formatDay, todayIn } from "@/shared/lib/format";
import { GeolocationError } from "@/shared/lib/geolocation";
import { EASE_OUT } from "@/shared/lib/motion";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { useMarkAttendance, useMonthAttendance, useSelfAttendance, useSelfMonth, useSelfToday } from "../hooks/use-hr";
import type { HrAttendance, HrMonthAttendance } from "../types";
import { AttendanceCalendar } from "./attendance-calendar";
import { canRequestFor, CorrectionRequests, RequestCorrectionDialog } from "./corrections";
import { SectionCard } from "./section-card";
import { StaffPicker } from "./staff-picker";
import { useTabParam } from "@/shared/hooks/use-tab-param";

const thisMonth = (tz: string) => todayIn(tz).slice(0, 7);

const clock = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone }).format(new Date(iso));

// "8 h 24 min" between check-in and check-out.
export function workedLabel(checkInAt: string, checkOutAt: string) {
  const minutes = Math.max(0, Math.round((new Date(checkOutAt).getTime() - new Date(checkInAt).getTime()) / 60_000));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}

// "Checked in at 09:41" / "Checked out at 18:05, 8 h 24 min".
export function attendanceToast(a: HrAttendance, kind: "in" | "out", timeZone: string, who?: string) {
  const verb = who ? `${who} checked` : "Checked";
  if (kind === "in" || !a.checkOutAt) return `${verb} in at ${clock(a.checkInAt, timeZone)}`;
  return `${verb} out at ${clock(a.checkOutAt, timeZone)}, ${workedLabel(a.checkInAt, a.checkOutAt)}`;
}

// API refusals (OUTSIDE_HOSPITAL gives the distance) and location failures (permission denied,
// timeout) both carry a message written to be shown as is.
export const errorText = (e: unknown) =>
  e instanceof ApiError || e instanceof GeolocationError ? e.message : "The server could not be reached. Try again.";

export type AttendanceState = { state: "none" } | { state: "open"; record: HrAttendance } | { state: "done"; record: HrAttendance };

// Where today stands: an open check-in (today's, or last night's shift still open), done, or not yet in.
export function attendanceState(data: HrMonthAttendance | undefined, today: string, now = Date.now()): AttendanceState {
  const days = data?.days ?? [];
  const todays = days.find((d) => d.date === today)?.attendance ?? null;
  if (todays) return todays.checkOutAt ? { state: "done", record: todays } : { state: "open", record: todays };
  const yesterday = new Date(`${today}T00:00:00Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  const last = days.find((d) => d.date === yesterday.toISOString().slice(0, 10))?.attendance ?? null;
  // Last night's shift still open, within the 26 hours the server will close.
  if (last && !last.checkOutAt && now - new Date(last.checkInAt).getTime() <= 26 * 3_600_000) return { state: "open", record: last };
  return { state: "none" };
}

type ButtonState = { state: "none" } | { state: "open" | "done"; record: Pick<HrAttendance, "checkInAt" | "checkOutAt"> };

function StateButtons({ state, pending, timeZone, onAct, inLabel, outLabel }: { state: ButtonState; pending: boolean; timeZone: string; onAct: (kind: "in" | "out") => void; inLabel: string; outLabel: string }) {
  if (state.state === "done") {
    return (
      <span className="inline-flex items-center gap-2 text-label text-success">
        <CheckCircle2 size={18} aria-hidden /> Done for today: {clock(state.record.checkInAt, timeZone)}–{clock(state.record.checkOutAt!, timeZone)}
      </span>
    );
  }
  if (state.state === "open") {
    return (
      <div className="flex items-center gap-3">
        <span className="text-label text-ink-muted">
          In since <span className="font-mono">{clock(state.record.checkInAt, timeZone)}</span>
        </span>
        <Button variant="secondary" onClick={() => onAct("out")} disabled={pending}>
          <LogOut size={18} aria-hidden /> {outLabel}
        </Button>
      </div>
    );
  }
  return (
    <Button onClick={() => onAct("in")} disabled={pending}>
      <LogIn size={18} aria-hidden /> {inLabel}
    </Button>
  );
}

// HR's attendance: a staff member's month, and the on-duty / correction requests to decide.
export function AttendancePage() {
  const [tab, setTab] = useTabParam<"month" | "requests">("month", ["month",  "requests"]);
  return (
    <>
      <PageHeader title="Attendance" description="Mark check-in and check-out, see a staff member's month, and decide on-duty and correction requests." />
      <Tabs
        label="Attendance"
        active={tab}
        onChange={setTab}
        tabs={[
          { key: "month", label: "Staff month", content: <StaffMonth /> },
          { key: "requests", label: "Correction requests", content: <CorrectionRequests /> },
        ]}
      />
    </>
  );
}

function StaffMonth() {
  const { hospital } = useSessionInfo();
  const tz = hospital.timezone;
  const canMark = usePermission("hr.attendance.manage");
  const [staff, setStaff] = useState({ id: "", name: "" });
  const [month, setMonth] = useState(() => thisMonth(tz));
  const data = useMonthAttendance(staff.id, month);
  // Today's state comes from the current month, whatever month is on screen.
  const current = useMonthAttendance(staff.id, thisMonth(tz));
  const mark = useMarkAttendance();
  const [error, setError] = useState<string | null>(null);
  const state = attendanceState(current.data, todayIn(tz));
  const act = (kind: "in" | "out") => {
    setError(null);
    mark.mutate({ staffId: staff.id, kind }, { onSuccess: (a) => toast(attendanceToast(a, kind, tz, staff.name)), onError: (e) => setError(errorText(e)) });
  };
  const pick = (id: string, name: string) => {
    setError(null);
    setStaff({ id, name });
  };
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Staff member" htmlFor="att-staff">
          <StaffPicker id="att-staff" value={staff.id} selectedLabel={staff.name} onChange={pick} />
        </Field>
        {canMark && staff.id && current.data && (
          <StateButtons state={state} pending={mark.isPending} timeZone={tz} onAct={act} inLabel="Check in now" outLabel="Check out now" />
        )}
      </div>
      {error && (
        <Alert tone="warning" title="Not marked">
          {error}
        </Alert>
      )}
      {staff.id ? (
        <AttendanceCalendar
          month={month}
          onMonthChange={setMonth}
          today={todayIn(tz)}
          timeZone={tz}
          data={data.data}
          loading={data.isPending}
          error={data.error ? errorText(data.error) : undefined}
        />
      ) : (
        <Alert tone="info" title="Choose a staff member">
          Their month shows each day as present, on duty, half day, absent (rostered but not checked in), on leave or off.
        </Alert>
      )}
    </div>
  );
}

// The staff home's check-in control: today's state and time, and one button. Hidden for a login
// with no staff profile. Front desk sees the result as the doctor's presence within 30 s.
export function MyCheckInCard() {
  const { hospital } = useSessionInfo();
  const tz = hospital.timezone;
  const current = useSelfToday();
  const mark = useSelfAttendance();
  const [error, setError] = useState<string | null>(null);
  if (current.data === null) return null;
  const today = current.data;
  const state: ButtonState = today && today.state !== "none" && today.checkInAt ? { state: today.state, record: { checkInAt: today.checkInAt, checkOutAt: today.checkOutAt } } : { state: "none" };
  const act = (kind: "in" | "out") => {
    setError(null);
    mark.mutate(kind, { onSuccess: (a) => toast(attendanceToast(a, kind, tz)), onError: (e) => setError(errorText(e)) });
  };
  return (
    <Card
      title="My check-in"
      description={state.state === "none" ? "Not checked in today. Check in so the front desk knows you are here." : "The front desk sees this beside your name."}
      action={current.data ? <StateButtons state={state} pending={mark.isPending} timeZone={tz} onAct={act} inLabel="Check in" outLabel="Check out" /> : null}
    >
      {current.isError && !error && <p className="text-ink-muted">{errorText(current.error)}</p>}
      {error && (
        <Alert tone="warning" title="Not marked">
          {error}
        </Alert>
      )}
    </Card>
  );
}

// The page header of My attendance: today's date and whose attendance this is.
export function MyAttendanceHeader() {
  const { hospital, userName } = useSessionInfo();
  const today = todayIn(hospital.timezone);
  const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: "UTC" }).format(new Date(`${today}T00:00:00Z`));
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
      <div className="flex min-w-0 items-center gap-3">
        <BackButton fallback="/dashboard" className="-ml-2" />
        <div className="min-w-0">
          <p className="text-eyebrow font-semibold tracking-[0.06em] text-ink-muted uppercase">My attendance and leave</p>
          <h1 className="truncate text-page-title">{userName}</h1>
        </div>
      </div>
      <p className="inline-flex items-center gap-2 text-ink-muted">
        <CalendarDays size={20} aria-hidden />
        <span>
          {weekday}, <span className="font-mono text-ink">{formatDay(today)}</span>
        </span>
      </p>
    </header>
  );
}

const HERO: Record<AttendanceState["state"], { title: string; tone: string; dot: string }> = {
  none: { title: "Not checked in yet", tone: "border-border", dot: "bg-border-strong" },
  open: { title: "Checked in", tone: "border-success/40", dot: "bg-success" },
  done: { title: "Done for today", tone: "border-primary/40", dot: "bg-primary" },
};

// One time on the Today card: a label and the 24h time in mono.
function HeroTime({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-label text-ink-muted">{label}</span>
      <span className="font-mono text-[28px] leading-[34px] font-medium text-ink">{children}</span>
    </div>
  );
}

// Today at a glance: where the day stands in big type, the times, the GPS rule, and one button.
function TodayCard({ state, ready, pending, timeZone, onAct, error }: { state: AttendanceState; ready: boolean; pending: boolean; timeZone: string; onAct: (kind: "in" | "out") => void; error: ReactNode }) {
  const reduce = useReducedMotion();
  const hero = HERO[state.state];
  const record = state.state === "none" ? null : state.record;
  return (
    <section aria-label="Today" className={`flex flex-col gap-4 rounded-md border bg-surface p-4 sm:p-6 ${hero.tone}`}>
      <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 flex-col gap-4">
          <p className="text-eyebrow font-semibold tracking-[0.06em] text-ink-muted uppercase">Today</p>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={state.state}
              initial={reduce ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduce ? undefined : { opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: EASE_OUT }}
              className="flex flex-col gap-4"
            >
              <h2 className="inline-flex items-center gap-3 text-[28px] leading-[34px] font-semibold">
                <span aria-hidden className={`size-3 shrink-0 rounded-full ${hero.dot}`} />
                {hero.title}
              </h2>
              {record ? (
                <div className="flex flex-wrap gap-x-10 gap-y-3">
                  <HeroTime label="Checked in">{clock(record.checkInAt, timeZone)}</HeroTime>
                  <HeroTime label="Checked out">{record.checkOutAt ? clock(record.checkOutAt, timeZone) : "—"}</HeroTime>
                  {record.checkOutAt && <HeroTime label="Worked">{workedLabel(record.checkInAt, record.checkOutAt)}</HeroTime>}
                </div>
              ) : (
                <p className="max-w-prose text-ink-muted">Check in when you arrive, so the front desk knows you are here. Check out when you leave.</p>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
        <div className="flex flex-col items-stretch gap-3 sm:items-start lg:items-end">
          {ready && state.state === "none" && (
            <Button onClick={() => onAct("in")} disabled={pending} className="min-h-12 px-6">
              <LogIn size={20} aria-hidden /> Check in
            </Button>
          )}
          {ready && state.state === "open" && (
            <Button onClick={() => onAct("out")} disabled={pending} className="min-h-12 px-6">
              <LogOut size={20} aria-hidden /> Check out
            </Button>
          )}
          {state.state === "done" && (
            <span className="inline-flex items-center gap-2 text-label font-medium text-success">
              <CheckCircle2 size={20} aria-hidden /> Attendance recorded
            </span>
          )}
        </div>
      </div>
      <p className="flex items-start gap-2 border-t border-border pt-3 text-label text-ink-muted">
        <MapPin size={16} aria-hidden className="mt-0.5 shrink-0" />
        Check-in and check-out use your device&apos;s location (GPS). They work only inside the hospital; allow location access when your browser asks.
      </p>
      {error}
    </section>
  );
}

// The logged-in staff member's own attendance: the Today card and the month calendar.
// Leave and corrections are composed in by the page.
export function MyAttendanceCard() {
  const { hospital } = useSessionInfo();
  const tz = hospital.timezone;
  const [month, setMonth] = useState(() => thisMonth(tz));
  const data = useSelfMonth(month);
  const current = useSelfMonth(thisMonth(tz));
  const mark = useSelfAttendance();
  const [error, setError] = useState<string | null>(null);
  // The day a correction is being asked for ("" = choose in the form); null = dialog closed.
  const [requesting, setRequesting] = useState<string | null>(null);
  const today = todayIn(tz);
  const state = attendanceState(current.data, today);
  const act = (kind: "in" | "out") => {
    setError(null);
    mark.mutate(kind, { onSuccess: (a) => toast(attendanceToast(a, kind, tz)), onError: (e) => setError(errorText(e)) });
  };
  const noProfile = [current.error, data.error].some((e) => e instanceof ApiError && e.code === "NO_STAFF_PROFILE");
  if (noProfile) {
    return (
      <SectionCard icon={CalendarDays} title="My attendance">
        <Alert tone="info" title="No staff profile linked">
          Your login is not linked to a staff profile, so you cannot check in here. Ask HR to link your login to your staff profile.
        </Alert>
      </SectionCard>
    );
  }
  return (
    <>
      <TodayCard
        state={state}
        ready={!!current.data}
        pending={mark.isPending}
        timeZone={tz}
        onAct={act}
        error={
          error && (
            <Alert tone="warning" title="Not marked">
              {error}
              {current.data && state.state === "none" && " If you cannot check in here, request a correction once the day is over."}
            </Alert>
          )
        }
      />
      <SectionCard icon={CalendarDays} title="My month" description="Choose a day to see its times. Check-in did not record, or you were out on hospital work? Request on duty or a correction; HR approves it.">
        <AttendanceCalendar
          month={month}
          onMonthChange={setMonth}
          today={today}
          timeZone={tz}
          data={data.data}
          loading={data.isPending}
          error={data.error ? errorText(data.error) : undefined}
          onRequestCorrection={setRequesting}
          canRequest={(d) => canRequestFor(d, today)}
        />
      </SectionCard>
      {requesting !== null && <RequestCorrectionDialog date={requesting || undefined} onClose={() => setRequesting(null)} />}
    </>
  );
}
