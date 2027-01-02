"use client";


import { zodResolver } from "@hookform/resolvers/zod";
import {
  ArrowDown,
  ArrowUp,
  Bell,
  BellRing,
  CalendarClock,
  Check,
  ChevronsUp,
  Link2,
  LogIn,
  PhoneIncoming,
  Printer,
  Stethoscope,
  Undo2,
  UserPlus,
  UserSearch,
  UserX,
  Video,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { Alert } from "@/shared/components/alert";
import { Button, buttonClass } from "@/shared/components/button";
import { Dialog } from "@/shared/components/dialog";
import { Combobox } from "@/shared/components/combobox";
import { Field, Input } from "@/shared/components/field";
import { DatePicker } from "@/shared/components/date-picker";
import { usePermission } from "@/shared/hooks/use-permission";
import { formatDateTime, formatDay } from "@/shared/lib/format";
import { toast } from "@/shared/lib/toast";
import {
  useAssignDoctor,
  useChangeStatus,
  useCollectFee,
  useDoctorDays,
  useQueueMove,
  useReschedule,
  useSendReminder,
} from "../hooks/use-appointments";
import { cancelSchema } from "../schemas/appointment-schemas";
import type { Appointment, StatusTarget } from "../types";
import { SlotPicker } from "./slot-picker";
import { VideoLinkDialog } from "./video-link-dialog";

// A quiet compact button (icon and a short word) for the extras next to a row's main step. Its name is the aria-label and the tooltip.
const iconButton =
  "inline-flex h-8 items-center justify-center gap-1 rounded-sm px-1.5 text-caption whitespace-nowrap text-ink-muted cursor-pointer hover:bg-primary-soft hover:text-primary disabled:cursor-not-allowed disabled:opacity-50";

const DONE_WORDS: Record<StatusTarget, string> = {
  BOOKED: "moved back to booked",
  CHECKED_IN: "checked in",
  IN_CONSULTATION: "called in",
  COMPLETED: "seen",
  NO_SHOW: "marked as not come",
  CANCELLED: "cancelled",
};

function CancelDialog({
  appointment,
  open,
  onClose,
}: {
  appointment: Appointment;
  open: boolean;
  onClose: () => void;
}) {
  const change = useChangeStatus();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<z.input<typeof cancelSchema>, unknown, z.output<typeof cancelSchema>>({
    resolver: zodResolver(cancelSchema),
    defaultValues: { reason: "" },
  });
  const submit = handleSubmit(({ reason }) =>
    change.mutate(
      { id: appointment.id, status: "CANCELLED", reason, version: appointment.version },
      {
        onSuccess: () => {
          onClose();
          toast(`Token ${appointment.tokenNumber} cancelled`);
        },
      },
    ),
  );
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Cancel ${appointment.patient.fullName}'s appointment?`}
      description="The appointment is kept, marked cancelled with your reason. Its slot is free again."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Keep it
          </Button>
          <Button
            variant="danger"
            type="submit"
            form="appt-cancel-form"
            disabled={change.isPending}
          >
            Cancel appointment
          </Button>
        </>
      }
    >
      <form id="appt-cancel-form" onSubmit={submit} noValidate className="flex flex-col gap-3">
        {change.error && (
          <Alert tone="critical" title="Not cancelled">
            {change.error.message}
          </Alert>
        )}
        <Field label="Reason" htmlFor="appt-cancel-reason" required error={errors.reason?.message}>
          <Input id="appt-cancel-reason" invalid={!!errors.reason} {...register("reason")} />
        </Field>
      </form>
    </Dialog>
  );
}

function NoShowDialog({
  appointment,
  open,
  onClose,
}: {
  appointment: Appointment;
  open: boolean;
  onClose: () => void;
}) {
  const change = useChangeStatus();
  const [reason, setReason] = useState("");
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Mark ${appointment.patient.fullName} as no-show?`}
      description="The patient did not come. The appointment is kept, marked no-show, and its slot is free."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Keep it
          </Button>
          <Button
            variant="danger"
            disabled={change.isPending}
            onClick={() =>
              change.mutate(
                { id: appointment.id, status: "NO_SHOW", reason: reason.trim() || null, version: appointment.version },
                {
                  onSuccess: () => {
                    onClose();
                    toast(`Token ${appointment.tokenNumber} marked as not come`);
                  },
                },
              )
            }
          >
            Mark no-show
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {change.error && (
          <Alert tone="critical" title="Not marked">
            {change.error.message}
          </Alert>
        )}
        <Field label="Reason (optional)" htmlFor="appt-noshow-reason">
          <Input id="appt-noshow-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </div>
    </Dialog>
  );
}

function RescheduleDialog({
  appointment,
  open,
  onClose,
}: {
  appointment: Appointment;
  open: boolean;
  onClose: () => void;
}) {
  const reschedule = useReschedule();
  const [date, setDate] = useState(appointment.date);
  const [time, setTime] = useState("");
  const close = () => {
    reschedule.reset();
    setTime("");
    onClose();
  };
  return (
    <Dialog
      open={open}
      onClose={close}
      title={`Move ${appointment.patient.fullName}'s appointment`}
      description={`Now ${formatDay(appointment.date)} at ${appointment.time} with ${appointment.doctor.name}.`}
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button
            disabled={!time || reschedule.isPending}
            onClick={() =>
              reschedule.mutate(
                { id: appointment.id, date, time, version: appointment.version },
                {
                  onSuccess: (a) => {
                    close();
                    toast(`Moved to ${formatDay(a.date)} at ${a.time}, token ${a.tokenNumber}`);
                  },
                },
              )
            }
          >
            Move appointment
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {reschedule.error && (
          <Alert tone="critical" title="Not moved">
            {reschedule.error.message}
          </Alert>
        )}
        <Field label="Day" htmlFor="resched-date">
          <DatePicker
            id="resched-date"
            className="max-w-48"
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              setTime("");
            }}
          />
        </Field>
        {date && (
          <SlotPicker
            doctorId={appointment.doctor.id ?? ""}
            date={date}
            value={time}
            onChange={setTime}
          />
        )}
      </div>
    </Dialog>
  );
}

// A phone booking with no doctor: the desk picks one (and a time, if the caller wants one).
function AssignDoctorDialog({
  appointment,
  open,
  onClose,
}: {
  appointment: Appointment;
  open: boolean;
  onClose: () => void;
}) {
  const assign = useAssignDoctor();
  const doctors = useDoctorDays(appointment.date);
  const [doctorId, setDoctorId] = useState("");
  const [time, setTime] = useState("");
  const close = () => {
    assign.reset();
    onClose();
  };
  return (
    <Dialog
      open={open}
      onClose={close}
      title={`Choose a doctor for ${appointment.patient.fullName}`}
      description={`${formatDay(appointment.date)}. The token is given when you save.`}
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button
            disabled={!doctorId || assign.isPending}
            onClick={() =>
              assign.mutate(
                { id: appointment.id, doctorId, time: time || null, version: appointment.version },
                {
                  onSuccess: (a) => {
                    close();
                    toast(`Token ${a.tokenNumber} with ${a.doctor.name}`);
                  },
                },
              )
            }
          >
            Assign doctor
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {assign.error && (
          <Alert tone="critical" title="Not assigned">
            {assign.error.message}
          </Alert>
        )}
        <Field label="Doctor" htmlFor="assign-doctor" required>
          <Combobox
            id="assign-doctor"
            value={doctorId}
            onChange={(v) => {
              setDoctorId(v);
              setTime("");
            }}
            loading={doctors.isPending} error={doctors.error?.message}
            placeholder="Doctor's name or department"
            emptyMessage="No doctor matches."
            options={(doctors.data ?? []).map((d) => ({
              value: d.id,
              label: d.fullName,
              caption: d.department?.name ?? d.specialty ?? undefined,
              disabled: d.onLeave || d.sessions.length === 0,
            }))}
          />
        </Field>
        {doctorId && (
          <SlotPicker doctorId={doctorId} date={appointment.date} value={time} onChange={setTime} />
        )}
      </div>
    </Dialog>
  );
}

// The next steps for one appointment, as buttons, for the people allowed to take them: the desk
// checks in, moves, cancels and marks no-shows; the doctor calls in and completes.
export function AppointmentActions({
  appointment,
  onHasRecord,
  canMoveUp = true,
  canMoveDown = true,
}: {
  appointment: Appointment;
  onHasRecord?: (a: Appointment) => void;
  // False when the patient is already first (or last) among the waiting patients shown.
  canMoveUp?: boolean;
  canMoveDown?: boolean;
}) {
  const canBook = usePermission("appointments.book");
  const canConsult = usePermission("appointments.consult");
  const canBill = usePermission("billing.bills.create");
  const canOpdConsult = usePermission("opd.consult");
  const change = useChangeStatus();
  const remind = useSendReminder();
  const collectFee = useCollectFee();
  const router = useRouter();
  const move = useQueueMove();
  const [cancelling, setCancelling] = useState(false);
  const [noShow, setNoShow] = useState(false);
  const [moving, setMoving] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [editingLink, setEditingLink] = useState(false);
  const a = appointment;
  const step = (status: StatusTarget) =>
    change.mutate(
      { id: a.id, status, reason: null, version: a.version },
      { onSuccess: () => toast(`Token ${a.tokenNumber} ${DONE_WORDS[status]}`) },
    );
  // When the row was shown: "Did not come" appears once the slot time has passed (the API checks too).
  const [shownAt] = useState(() => Date.now());
  const past = a.startAt !== null && new Date(a.startAt).getTime() < shownAt;

  return (
    <div className="flex min-w-[21rem] flex-wrap items-center justify-end gap-x-1 gap-y-1">
      {a.mode === "TELECONSULT" &&
        a.videoLink &&
        (a.status === "BOOKED" || a.status === "CHECKED_IN" || a.status === "IN_CONSULTATION") && (
          <a
            href={a.videoLink}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClass("secondary", "sm")}
          >
            <Video size={16} aria-hidden /> Join video
          </a>
        )}
      {a.status === "BOOKED" && canBook && (
        <>
          {!a.doctor.id && (
            <Button size="sm" variant="secondary" onClick={() => setAssigning(true)}>
              <Stethoscope size={16} aria-hidden /> Assign doctor
            </Button>
          )}
          {a.isGuest && a.doctor.id ? (
            <Link
              href={`/patients/new?appointment=${a.id}&name=${encodeURIComponent(a.patient.fullName)}&phone=${encodeURIComponent(a.guestPhone ?? "")}`}
              className={buttonClass("primary", "sm")}
            >
              <UserPlus size={16} aria-hidden /> Register and check in
            </Link>
          ) : null}
          {a.isGuest && a.doctor.id && onHasRecord ? (
            <Button size="sm" variant="secondary" onClick={() => onHasRecord(a)}>
              <UserSearch size={16} aria-hidden /> Has a record
            </Button>
          ) : null}
          {!a.isGuest && a.doctor.id && (
            <Button size="sm" disabled={change.isPending} onClick={() => step("CHECKED_IN")}>
              <LogIn size={16} aria-hidden /> Check in
            </Button>
          )}
        </>
      )}
      {a.status === "CHECKED_IN" && canOpdConsult && (
        <Link href={`/opd/consult/${a.id}`} className={buttonClass("primary", "sm")}>
          <Stethoscope size={16} aria-hidden /> Start visit
        </Link>
      )}
      {a.status === "CHECKED_IN" && canConsult && !canOpdConsult && (
        <Button size="sm" disabled={change.isPending} onClick={() => step("IN_CONSULTATION")}>
          <PhoneIncoming size={16} aria-hidden /> Call in
        </Button>
      )}
      {a.status === "CHECKED_IN" && canBook && (canMoveUp || canMoveDown) && (
        <span
          className="flex gap-0.5"
          role="group"
          aria-label={`Move token ${a.tokenNumber} in the line`}
        >
          {(
            [
              ["FRONT", "Move to front", ChevronsUp, "Front"],
              ["UP", "Move up one", ArrowUp, "Up"],
              ["DOWN", "Move down one", ArrowDown, "Down"],
            ] as const
          )
            .filter(([m]) => (m === "DOWN" ? canMoveDown : canMoveUp))
            .map(([m, label, Icon, short]) => (
            <button
              key={m}
              type="button"
              className={iconButton}
              aria-label={label}
              title={label}
              disabled={move.isPending}
              onClick={() =>
                move.mutate(
                  { id: a.id, move: m, version: a.version },
                  { onSuccess: () => toast(`Token ${a.tokenNumber}: ${label.toLowerCase()}`) },
                )
              }
            >
              <Icon size={16} aria-hidden /> {short}
            </button>
          ))}
        </span>
      )}
      {a.status === "IN_CONSULTATION" &&
        (canOpdConsult ? (
          <Link href={`/opd/consult/${a.id}`} className={buttonClass("primary", "sm")}>
            <Stethoscope size={16} aria-hidden /> Open consultation
          </Link>
        ) : canConsult ? (
          <Button size="sm" disabled={change.isPending} onClick={() => step("COMPLETED")}>
            <Check size={16} aria-hidden /> Complete visit
          </Button>
        ) : null)}

      {(a.status === "BOOKED" || a.status === "CHECKED_IN" || a.status === "IN_CONSULTATION" || a.status === "COMPLETED") && canBill && a.patient.id && a.doctor.id && !a.feeBill?.paid && (
        <Button
          size="sm"
          variant="secondary"
          disabled={collectFee.isPending}
          onClick={() =>
            collectFee.mutate(a.id, {
              onSuccess: ({ billId }) => router.push(`/billing/${billId}`),
              onError: (error) => toast(error.message, "info"),
            })
          }
        >
          Collect fee
        </Button>
      )}

      {a.feeBill?.paid && (
        <Link href={`/billing/${a.feeBill.billId}`} className={buttonClass("ghost", "sm")}>
          Fee paid, view bill
        </Link>
      )}
      {a.status === "COMPLETED" && canBill && a.patient.id && (
        <Link href={`/billing/new?patientId=${a.patient.id}`} className={buttonClass("primary", "sm")}>
          Bill
        </Link>
      )}

      {/* Quiet extras: compact icon + short word; the full name is the tooltip and accessible name. */}
      <span
        className="ml-1 flex items-center gap-0.5 border-l border-border pl-1.5"
        role="group"
        aria-label={`More for token ${a.tokenNumber}`}
      >
        {a.mode === "TELECONSULT" &&
          (a.status === "BOOKED" || a.status === "CHECKED_IN" || a.status === "IN_CONSULTATION") &&
          (canBook || canConsult) && (
            <button
              type="button"
              className={iconButton}
              aria-label={a.videoLink ? "Edit video link" : "Set video link"}
              title={a.videoLink ? "Edit video link" : "Set video link"}
              onClick={() => setEditingLink(true)}
            >
              <Link2 size={16} aria-hidden /> Link
            </button>
          )}
        {a.status !== "CANCELLED" && canBook && (
          <Link
            href={`/appointments/${a.id}/slip`}
            className={iconButton}
            aria-label="Print slip"
            title="Print slip"
          >
            <Printer size={16} aria-hidden /> Slip
          </Link>
        )}
        {a.status === "BOOKED" && canBook && (
          <>
            <button
              type="button"
              className={iconButton}
              disabled={remind.isPending}
              aria-label={a.remindedAt ? "Remind again" : "Send reminder"}
              title={
                a.remindedAt
                  ? `Remind again (last reminded ${formatDateTime(a.remindedAt)})`
                  : "Send reminder"
              }
              onClick={() =>
                remind.mutate(a.id, {
                  onSuccess: () => toast(`Reminder queued for token ${a.tokenNumber}`),
                })
              }
            >
              {a.remindedAt ? <BellRing size={16} aria-hidden /> : <Bell size={16} aria-hidden />} Remind
            </button>
            {a.doctor.id && (
              <button
                type="button"
                className={iconButton}
                aria-label="Move to another time"
                title="Move to another time"
                onClick={() => setMoving(true)}
              >
                <CalendarClock size={16} aria-hidden /> Move
              </button>
            )}
            {past && (
              <button
                type="button"
                className={iconButton}
                disabled={change.isPending}
                aria-label="No-show"
                title="Mark as no-show"
                onClick={() => setNoShow(true)}
              >
                <UserX size={16} aria-hidden /> No-show
              </button>
            )}
          </>
        )}
        {a.status === "CHECKED_IN" && canBook && (
          <button
            type="button"
            className={iconButton}
            disabled={change.isPending}
            aria-label="Undo check-in"
            title="Undo check-in"
            onClick={() => step("BOOKED")}
          >
            <Undo2 size={16} aria-hidden /> Undo
          </button>
        )}
        {(a.status === "BOOKED" || a.status === "CHECKED_IN") && canBook && (
          <button
            type="button"
            className={`${iconButton} hover:!bg-critical-soft hover:!text-critical`}
            aria-label="Cancel appointment"
            title="Cancel appointment"
            onClick={() => setCancelling(true)}
          >
            <X size={16} aria-hidden /> Cancel
          </button>
        )}
      </span>
      {(change.error ?? remind.error ?? move.error) && (
        <span className="basis-full text-right text-caption text-critical">
          {(change.error ?? remind.error ?? move.error)!.message}
        </span>
      )}
      <CancelDialog appointment={a} open={cancelling} onClose={() => setCancelling(false)} />
      <NoShowDialog appointment={a} open={noShow} onClose={() => setNoShow(false)} />
      {a.mode === "TELECONSULT" && (
        <VideoLinkDialog appointment={a} open={editingLink} onClose={() => setEditingLink(false)} />
      )}
      {a.status === "BOOKED" && !a.doctor.id && (
        <AssignDoctorDialog appointment={a} open={assigning} onClose={() => setAssigning(false)} />
      )}
      {a.status === "BOOKED" && a.doctor.id && (
        <RescheduleDialog appointment={a} open={moving} onClose={() => setMoving(false)} />
      )}
    </div>
  );
}
