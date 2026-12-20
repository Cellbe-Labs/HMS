"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { FilePen } from "lucide-react";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { ConfirmDialog } from "@/shared/components/confirm-dialog";
import { DataTable, type Column } from "@/shared/components/data-table";
import { DatePicker } from "@/shared/components/date-picker";
import { Dialog } from "@/shared/components/dialog";
import { Field, Input, Select, Textarea } from "@/shared/components/field";
import { StatusPill } from "@/shared/components/status-pill";
import { usePermission } from "@/shared/hooks/use-permission";
import { applyApiErrors } from "@/shared/lib/forms";
import { formatDay, todayIn } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { useCorrections, useDecideCorrection, useOwnCorrections, useRequestCorrection } from "../hooks/use-hr";
import { correctionSchema, correctionToBody, type CorrectionFormInput, type CorrectionFormValues } from "../schemas/hr-schemas";
import { CORRECTION_KIND_LABELS, LEAVE_STATUS_LABELS, LEAVE_STATUS_TONES, type CorrectionKind, type HrAttendanceCorrection, type LeaveStatus } from "../types";
import { SectionCard } from "./section-card";

// How far back a day can be filled in (the API refuses older days).
export const CORRECTION_DAYS_BACK = 30;

const clock = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone }).format(new Date(iso));

const minusDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};

// Whether a day can still be asked for: today or up to 30 days back.
export const canRequestFor = (date: string, today: string) => date <= today && date >= minusDays(today, CORRECTION_DAYS_BACK);

const times = (c: HrAttendanceCorrection, tz: string) => `${clock(c.checkInAt, tz)}–${clock(c.checkOutAt, tz)}`;

const KIND_HINTS: Record<CorrectionKind, string> = {
  ON_DUTY: "Hospital work away from the hospital: a camp, training, a home visit.",
  MISSED_PUNCH: "You were at the hospital but the check-in or check-out did not record (GPS failed, or you forgot).",
};

// The staff member asks for a day to be filled in. HR approves it; then the day counts as worked.
export function RequestCorrectionDialog({ onClose, date, kind }: { onClose: () => void; date?: string; kind?: CorrectionKind }) {
  const { hospital } = useSessionInfo();
  const today = todayIn(hospital.timezone);
  const request = useRequestCorrection();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    control,
    formState: { errors },
  } = useForm<CorrectionFormInput, unknown, CorrectionFormValues>({
    resolver: zodResolver(correctionSchema),
    defaultValues: { workDate: date ?? today, kind: kind ?? "MISSED_PUNCH", checkInTime: "", checkOutTime: "", reason: "" },
  });
  const [chosen, inTime, outTime] = useWatch({ control, name: ["kind", "checkInTime", "checkOutTime"] }) as [CorrectionKind, string, string];
  const overnight = /^\d{2}:\d{2}$/.test(inTime) && /^\d{2}:\d{2}$/.test(outTime) && outTime < inTime;
  const submit = handleSubmit((values) => {
    setFormError(null);
    request.mutate(correctionToBody(values), {
      onSuccess: (c) => {
        toast(`Request sent for ${formatDay(c.workDate)}`);
        onClose();
      },
      onError: (error) => setFormError(applyApiErrors(error, setError, ["workDate", "kind", "checkInTime", "checkOutTime", "reason"])),
    });
  });
  return (
    <Dialog
      open
      onClose={onClose}
      title="Request on duty or correction"
      description="For a day your attendance did not record. HR checks it; once approved, the day counts as worked."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="correction-form" disabled={request.isPending}>
            Send request
          </Button>
        </>
      }
    >
      <form id="correction-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        {formError && (
          <Alert tone="warning" title="Request not sent">
            {formError}
          </Alert>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Day" htmlFor="corr-date" required error={errors.workDate?.message} hint={`Today or up to ${CORRECTION_DAYS_BACK} days back`}>
            <DatePicker id="corr-date" className="font-mono" min={minusDays(today, CORRECTION_DAYS_BACK)} max={today} invalid={!!errors.workDate} {...register("workDate")} />
          </Field>
          <Field label="What happened" htmlFor="corr-kind" required error={errors.kind?.message}>
            <Select id="corr-kind" invalid={!!errors.kind} {...register("kind")}>
              <option value="MISSED_PUNCH">{CORRECTION_KIND_LABELS.MISSED_PUNCH}</option>
              <option value="ON_DUTY">{CORRECTION_KIND_LABELS.ON_DUTY}</option>
            </Select>
          </Field>
        </div>
        {KIND_HINTS[chosen] && <p className="text-label text-ink-muted">{KIND_HINTS[chosen]}</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Check-in time" htmlFor="corr-in" required error={errors.checkInTime?.message} hint="24-hour, e.g. 09:00">
            <Input id="corr-in" inputMode="numeric" placeholder="09:00" className="font-mono" invalid={!!errors.checkInTime} {...register("checkInTime")} />
          </Field>
          <Field label="Check-out time" htmlFor="corr-out" required error={errors.checkOutTime?.message} hint={overnight ? "Next morning (night shift)" : "24-hour, e.g. 17:30"}>
            <Input id="corr-out" inputMode="numeric" placeholder="17:30" className="font-mono" invalid={!!errors.checkOutTime} {...register("checkOutTime")} />
          </Field>
        </div>
        <Field label="Reason" htmlFor="corr-reason" required error={errors.reason?.message}>
          <Textarea id="corr-reason" rows={3} invalid={!!errors.reason} placeholder="e.g. Health camp at Narela; GPS did not work at check-in" {...register("reason")} />
        </Field>
      </form>
    </Dialog>
  );
}

function StatusCell({ c }: { c: HrAttendanceCorrection }) {
  return <StatusPill tone={LEAVE_STATUS_TONES[c.status]}>{LEAVE_STATUS_LABELS[c.status]}</StatusPill>;
}

// The logged-in staff member's requests, with Cancel for pending ones.
export function MyCorrectionsCard() {
  const { hospital } = useSessionInfo();
  const tz = hospital.timezone;
  const [page, setPage] = useState(1);
  const mine = useOwnCorrections({ page, pageSize: 10 });
  const decide = useDecideCorrection();
  const [requesting, setRequesting] = useState(false);
  const [cancelling, setCancelling] = useState<HrAttendanceCorrection | null>(null);
  const columns: Column<HrAttendanceCorrection>[] = [
    { key: "day", header: "Day", cell: (c) => <span className="font-mono text-label whitespace-nowrap">{formatDay(c.workDate)}</span> },
    {
      key: "kind",
      header: "Request",
      cell: (c) => (
        <span className="flex flex-col">
          <span className="font-medium">{CORRECTION_KIND_LABELS[c.kind]}</span>
          <span className="text-caption text-ink-muted">{c.reason}</span>
        </span>
      ),
    },
    { key: "times", header: "Times", cell: (c) => <span className="font-mono text-label whitespace-nowrap">{times(c, tz)}</span> },
    { key: "status", header: "Status", cell: (c) => <StatusCell c={c} /> },
    { key: "note", header: "HR note", cell: (c) => c.decisionNote ?? (c.decidedByName ? `By ${c.decidedByName}` : "—") },
  ];
  return (
    <SectionCard
      icon={FilePen}
      title="My on-duty and correction requests"
      description="For days your check-in did not record, or you were out on hospital work. HR approves them."
      action={
        <Button variant="secondary" onClick={() => setRequesting(true)}>
          <FilePen size={20} aria-hidden /> Request on duty / correction
        </Button>
      }
    >
      <DataTable
        caption="My on-duty and correction requests"
        columns={columns}
        rows={mine.data?.data}
        rowKey={(c) => c.id}
        loading={mine.isPending}
        busy={mine.isPlaceholderData}
        error={mine.error?.message}
        emptyMessage="No requests yet."
        actions={(c) =>
          c.status === "PENDING" ? (
            <Button size="sm" variant="ghost" onClick={() => setCancelling(c)}>
              Cancel request
            </Button>
          ) : null
        }
        pagination={mine.data && { ...mine.data.meta, onPageChange: setPage }}
      />
      {requesting && <RequestCorrectionDialog onClose={() => setRequesting(false)} />}
      <ConfirmDialog
        open={cancelling !== null}
        onClose={() => {
          decide.reset();
          setCancelling(null);
        }}
        title="Cancel this request?"
        confirmLabel="Cancel request"
        cancelLabel="Keep request"
        pending={decide.isPending}
        error={decide.error?.message}
        errorTitle="Not cancelled"
        onConfirm={() =>
          cancelling &&
          decide.mutate(
            { id: cancelling.id, decision: "cancel", version: cancelling.version },
            {
              onSuccess: () => {
                toast("Request cancelled");
                setCancelling(null);
              },
            },
          )
        }
      >
        {cancelling && `${CORRECTION_KIND_LABELS[cancelling.kind]} for ${formatDay(cancelling.workDate)}. You can send a new one afterwards.`}
      </ConfirmDialog>
    </SectionCard>
  );
}

function DecideDialog({ request, decision, onClose }: { request: HrAttendanceCorrection; decision: "approve" | "reject"; onClose: () => void }) {
  const { hospital } = useSessionInfo();
  const decide = useDecideCorrection();
  const [note, setNote] = useState("");
  const approve = decision === "approve";
  const run = () =>
    decide.mutate(
      { id: request.id, decision, version: request.version, note: note.trim() || null },
      {
        onSuccess: () => {
          toast(approve ? `Approved: ${formatDay(request.workDate)} filled in` : "Request rejected");
          onClose();
        },
      },
    );
  return (
    <ConfirmDialog
      open
      onClose={onClose}
      title={approve ? "Approve this request?" : "Reject this request?"}
      confirmLabel={approve ? "Approve request" : "Reject request"}
      tone={approve ? "primary" : "danger"}
      pending={decide.isPending}
      error={decide.error?.message}
      errorTitle="Not changed"
      onConfirm={run}
    >
      <div className="flex flex-col gap-3">
        <p>
          {request.staff.name ?? "Staff member"}: {CORRECTION_KIND_LABELS[request.kind].toLowerCase()} on {formatDay(request.workDate)},{" "}
          <span className="font-mono">{times(request, hospital.timezone)}</span>.{" "}
          {approve ? "The day's attendance will be set to these times, marked on duty." : "Attendance is not changed."}
        </p>
        <Field label="Note (optional)" htmlFor="corr-note">
          <Input id="corr-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </ConfirmDialog>
  );
}

// HR's list of requests: pending first by default, approve or reject (never your own; the API refuses).
export function CorrectionRequests() {
  const { hospital } = useSessionInfo();
  const tz = hospital.timezone;
  const canDecide = usePermission("hr.attendance.manage");
  const [status, setStatus] = useState<LeaveStatus | "">("PENDING");
  const [page, setPage] = useState(1);
  const list = useCorrections({ page, pageSize: 25, status: status || undefined });
  const [deciding, setDeciding] = useState<{ request: HrAttendanceCorrection; decision: "approve" | "reject" } | null>(null);
  const columns: Column<HrAttendanceCorrection>[] = [
    { key: "staff", header: "Staff", cell: (c) => <span className="font-medium">{c.staff.name ?? "—"}</span> },
    { key: "day", header: "Day", cell: (c) => <span className="font-mono">{formatDay(c.workDate)}</span> },
    { key: "kind", header: "Type", cell: (c) => CORRECTION_KIND_LABELS[c.kind] },
    { key: "times", header: "Times", cell: (c) => <span className="font-mono">{times(c, tz)}</span> },
    { key: "reason", header: "Reason", cell: (c) => c.reason },
    { key: "status", header: "Status", cell: (c) => <StatusCell c={c} /> },
  ];
  return (
    <>
      <DataTable
        caption="On-duty and correction requests"
        columns={columns}
        rows={list.data?.data}
        rowKey={(c) => c.id}
        loading={list.isPending}
        busy={list.isPlaceholderData}
        error={list.error?.message}
        emptyMessage={status === "PENDING" ? "No requests waiting." : "No requests."}
        toolbar={
          <Field label="Status" htmlFor="corr-filter">
            <Select
              id="corr-filter"
              value={status}
              onChange={(e) => {
                setPage(1);
                setStatus(e.target.value as LeaveStatus | "");
              }}
            >
              <option value="">All</option>
              {Object.entries(LEAVE_STATUS_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>
        }
        actions={(c) =>
          canDecide && c.status === "PENDING" ? (
            <div className="flex gap-2">
              <Button size="sm" onClick={() => setDeciding({ request: c, decision: "approve" })}>
                Approve
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setDeciding({ request: c, decision: "reject" })}>
                Reject
              </Button>
            </div>
          ) : null
        }
        pagination={list.data && { ...list.data.meta, onPageChange: setPage }}
      />
      {deciding && <DecideDialog request={deciding.request} decision={deciding.decision} onClose={() => setDeciding(null)} />}
    </>
  );
}
