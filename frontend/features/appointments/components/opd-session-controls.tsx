"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Clock, Pause, Play, Square } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { Card } from "@/shared/components/card";
import { ConfirmDialog } from "@/shared/components/confirm-dialog";
import { Dialog } from "@/shared/components/dialog";
import { Field, Input } from "@/shared/components/field";
import { SkeletonList } from "@/shared/components/skeleton";
import { ApiError } from "@/shared/lib/api-client";
import { formatDateTime } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { useChangeSession, useMyOpd, useSetDelay } from "../hooks/use-appointments";
import { delaySchema } from "../schemas/appointment-schemas";
import { APPOINTMENT_STATUS, type DoctorDay, type OpdSessionAction, type OpenPatient } from "../types";
import { DelayNotice, OpdSessionPill } from "./opd-session-pill";

type SessionDoctor = Pick<DoctorDay, "id" | "fullName" | "onLeave" | "sessions" | "sessionStatus" | "sessionStartedAt" | "sessionEndedAt" | "delayMinutes" | "delayReason" | "sessionVersion">;

const DONE: Record<OpdSessionAction, string> = { START: "OPD started", PAUSE: "OPD paused", END: "OPD ended" };

const time = (iso: string | null, timeZone: string) => (iso ? formatDateTime(iso, timeZone).split(" ").pop() : null);

function DelayDialog({ doctor, open, onClose }: { doctor: SessionDoctor; open: boolean; onClose: () => void }) {
  const setDelay = useSetDelay();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<z.input<typeof delaySchema>, unknown, z.output<typeof delaySchema>>({
    resolver: zodResolver(delaySchema),
    defaultValues: { delayMinutes: doctor.delayMinutes ?? 15, delayReason: doctor.delayReason ?? "" },
  });
  const close = () => {
    setDelay.reset();
    onClose();
  };
  const submit = handleSubmit((values) =>
    setDelay.mutate(
      { doctorId: doctor.id, ...values, version: doctor.sessionVersion },
      {
        onSuccess: () => {
          close();
          toast("Delay notice posted");
        },
      },
    ),
  );
  return (
    <Dialog
      open={open}
      onClose={close}
      title={`${doctor.fullName} is running late`}
      description="The front desk and the waiting-room screen show this. No-shows wait this much longer."
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" form="opd-delay-form" disabled={setDelay.isPending}>
            Post delay
          </Button>
        </>
      }
    >
      <form id="opd-delay-form" onSubmit={submit} noValidate className="flex flex-col gap-3">
        {setDelay.error && (
          <Alert tone="warning" title="Not posted">
            {setDelay.error.message}
          </Alert>
        )}
        <Field label="Minutes late" htmlFor="opd-delay-minutes" required error={errors.delayMinutes?.message}>
          <Input id="opd-delay-minutes" type="number" inputMode="numeric" className="max-w-32" invalid={!!errors.delayMinutes} {...register("delayMinutes")} />
        </Field>
        <Field label="Reason" htmlFor="opd-delay-reason" required hint="Plain words patients may read, e.g. In surgery. No patient details." error={errors.delayReason?.message}>
          <Input id="opd-delay-reason" maxLength={120} invalid={!!errors.delayReason} {...register("delayReason")} />
        </Field>
      </form>
    </Dialog>
  );
}

// Start, pause, resume and end a doctor's OPD today, and post a delay (decision 0025).
// The API checks who may: the doctor for their own OPD, the desk for anyone's.
export function OpdSessionControls({ doctor }: { doctor: SessionDoctor }) {
  const { hospital } = useSessionInfo();
  const change = useChangeSession();
  const setDelay = useSetDelay();
  const [delayOpen, setDelayOpen] = useState(false);
  const [waiting, setWaiting] = useState<OpenPatient[] | null>(null);
  // Ending cannot be undone today, so it is always confirmed, even with nobody waiting.
  const [confirmEnd, setConfirmEnd] = useState(false);
  const status = doctor.sessionStatus;
  const ended = status === "ENDED";
  const noSession = doctor.onLeave || doctor.sessions.length === 0;

  const run = (action: OpdSessionAction, confirm = false) =>
    change.mutate(
      { doctorId: doctor.id, action, confirm, version: doctor.sessionVersion },
      {
        onSuccess: () => {
          setWaiting(null);
          setConfirmEnd(false);
          toast(action === "START" && status === "PAUSED" ? "OPD resumed" : DONE[action]);
        },
        onError: (error) => {
          if (error instanceof ApiError && error.code === "PATIENTS_WAITING") {
            setConfirmEnd(false);
            setWaiting((error.details as { patients?: OpenPatient[] } | null)?.patients ?? []);
          }
        },
      },
    );

  const started = time(doctor.sessionStartedAt, hospital.timezone);
  const endedAt = time(doctor.sessionEndedAt, hospital.timezone);
  const showError = change.error && !(change.error instanceof ApiError && change.error.code === "PATIENTS_WAITING");

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <OpdSessionPill status={status} />
        <DelayNotice delayMinutes={doctor.delayMinutes} delayReason={doctor.delayReason} />
        {started && <span className="font-mono text-label text-ink-muted">Started {started}</span>}
        {endedAt && <span className="font-mono text-label text-ink-muted">Ended {endedAt}</span>}
      </div>
      {showError && (
        <Alert tone="warning" title="Not changed">
          {change.error!.message}
        </Alert>
      )}
      {setDelay.error && !delayOpen && (
        <Alert tone="warning" title="Delay not cleared">
          {setDelay.error.message}
        </Alert>
      )}
      {!ended && !noSession && (
        <div className="flex flex-wrap gap-2">
          {status !== "IN_PROGRESS" && (
            <Button size="sm" disabled={change.isPending} onClick={() => run("START")}>
              <Play size={16} aria-hidden /> {status === "PAUSED" ? "Resume OPD" : "Start OPD"}
            </Button>
          )}
          {status === "IN_PROGRESS" && (
            <Button size="sm" variant="secondary" disabled={change.isPending} onClick={() => run("PAUSE")}>
              <Pause size={16} aria-hidden /> Pause OPD
            </Button>
          )}
          {status !== "NOT_STARTED" && (
            <Button size="sm" variant="secondary" disabled={change.isPending} onClick={() => setConfirmEnd(true)}>
              <Square size={16} aria-hidden /> End OPD
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setDelayOpen(true)}>
            <Clock size={16} aria-hidden /> {doctor.delayMinutes ? "Change delay" : "Post delay"}
          </Button>
          {doctor.delayMinutes && (
            <Button
              size="sm"
              variant="ghost"
              disabled={setDelay.isPending}
              onClick={() =>
                setDelay.mutate({ doctorId: doctor.id, delayMinutes: null, delayReason: null, version: doctor.sessionVersion }, { onSuccess: () => toast("Delay notice cleared") })
              }
            >
              Clear delay
            </Button>
          )}
        </div>
      )}
      {doctor.onLeave && <p className="text-ink-muted">On leave today: OPD cannot start.</p>}
      {delayOpen && <DelayDialog doctor={doctor} open onClose={() => setDelayOpen(false)} />}
      <ConfirmDialog
        open={confirmEnd}
        onClose={() => {
          setConfirmEnd(false);
          change.reset();
        }}
        title={`End ${doctor.fullName}'s OPD for today?`}
        confirmLabel="End OPD"
        cancelLabel="Keep OPD open"
        pending={change.isPending}
        onConfirm={() => run("END")}
      >
        No more bookings, walk-ins or check-ins for this doctor today. OPD cannot be started again today.
      </ConfirmDialog>
      <ConfirmDialog
        open={waiting !== null}
        onClose={() => {
          setWaiting(null);
          change.reset();
        }}
        title="End OPD with patients still open?"
        confirmLabel="End OPD anyway"
        cancelLabel="Keep OPD open"
        pending={change.isPending}
        onConfirm={() => run("END", true)}
      >
        <p className="mb-2">These patients are still booked, waiting or with the doctor. Move or cancel them, or tell them to come another day.</p>
        <ul className="flex flex-col divide-y divide-border">
          {(waiting ?? []).map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-2 py-1.5">
              <span>
                <span className="font-mono">Token {p.tokenNumber}</span> · {p.name}
              </span>
              <span className="text-label text-ink-muted">{APPOINTMENT_STATUS[p.status].label}</span>
            </li>
          ))}
        </ul>
      </ConfirmDialog>
    </div>
  );
}

// The doctor's own OPD for today, on the home page and the queue. Shows nothing for a login that
// is not a doctor on duty today.
export function MyOpdCard() {
  const mine = useMyOpd();
  if (mine.isPending) return <SkeletonList rows={1} label="Checking your OPD" />;
  if (mine.isError || !mine.data) return null;
  const d = mine.data;
  return (
    <Card title="Your OPD today" description={d.sessions.map((s) => `${s.start}–${s.end}${s.room ? ` · ${s.room}` : ""}`).join(", ") || undefined}>
      <OpdSessionControls doctor={d} />
    </Card>
  );
}
