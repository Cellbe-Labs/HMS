"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Plus } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { useForm, useWatch } from "react-hook-form";
import { PatientPicker, usePatient, type PickedPatient } from "@/features/patients";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { DataTable, type Column } from "@/shared/components/data-table";
import { DatePicker, DateTimePicker } from "@/shared/components/date-picker";
import { Dialog } from "@/shared/components/dialog";
import { Field, Input, Select } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { StatusPill } from "@/shared/components/status-pill";
import { useListState } from "@/shared/hooks/use-list-state";
import { usePermission } from "@/shared/hooks/use-permission";
import { applyApiErrors } from "@/shared/lib/forms";
import { formatDateTime, formatDay, todayIn } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { useBeds, useReleaseReservation, useReservations, useReserveBed } from "../hooks/use-beds";
import { reservationFormSchema, type ReservationFormInput, type ReservationFormValues } from "../schemas/beds-schemas";
import {
  BED_RESERVATION_STATUSES,
  BED_TYPE_LABELS,
  BED_TYPES,
  RESERVATION_STATUS_INFO,
  bedSuits,
  holdCountdown,
  type BedReservation,
  type BedReservationStatus,
} from "../types";

function ReserveDialog({ onClose }: { onClose: () => void }) {
  const { hospital } = useSessionInfo();
  const reserve = useReserveBed();
  const freeBeds = useBeds({ status: "FREE" });
  const [picked, setPicked] = useState<PickedPatient | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setValue,
    setError,
    formState: { errors },
  } = useForm<ReservationFormInput, unknown, ReservationFormValues>({
    resolver: zodResolver(reservationFormSchema),
    defaultValues: { patientId: "", bedType: "GENERAL", bedId: "", plannedDate: "", expiresAt: "", reason: "" },
  });
  const [patientId, bedType] = useWatch({ control, name: ["patientId", "bedType"] });
  const patient = usePatient(patientId);
  const beds = (freeBeds.data?.data ?? []).filter((b) => b.bedType === bedType && bedSuits(b, patient.data?.gender));

  const choose = (p: PickedPatient | null) => {
    setPicked(p);
    setValue("patientId", p?.id ?? "", { shouldValidate: p !== null });
  };

  const submit = handleSubmit((values) => {
    setFormError(null);
    reserve.mutate(values, {
      onSuccess: (res) => {
        toast(res.data.bedCode ? `Bed ${res.data.bedCode} held for ${res.data.patientName}` : `A bed held for ${res.data.patientName}`);
        onClose();
      },
      onError: (error) => setFormError(applyApiErrors(error, setError, ["patientId", "bedType", "bedId", "plannedDate", "expiresAt", "reason"])),
    });
  });

  return (
    <Dialog
      open
      onClose={onClose}
      title="Reserve a bed"
      description="Holds a bed for a planned admission. The hold ends when the patient is admitted, when you release it, or when it expires."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="reserve-form" disabled={reserve.isPending}>
            {reserve.isPending ? "Reserving…" : "Reserve bed"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {formError && (
          <Alert tone="critical" title="Not reserved">
            {formError}
          </Alert>
        )}
        {patientId ? (
          <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-surface p-3">
            <p>
              <span className="font-medium">{picked?.fullName ?? "Patient chosen"}</span>{" "}
              {picked && <span className="font-mono text-label text-ink-muted">{picked.mrn}</span>}
            </p>
            <Button variant="ghost" size="sm" onClick={() => choose(null)}>
              Change patient
            </Button>
          </div>
        ) : (
          <div>
            <PatientPicker title="Who is the bed for?" onPick={choose} />
            {errors.patientId && <p className="mt-1 text-caption text-critical">{errors.patientId.message}</p>}
          </div>
        )}
        <form id="reserve-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
          <Field label="Bed type" htmlFor="res-type" required error={errors.bedType?.message}>
            <Select id="res-type" {...register("bedType", { onChange: () => setValue("bedId", "") })}>
              {BED_TYPES.map((t) => (
                <option key={t} value={t}>
                  {BED_TYPE_LABELS[t]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Bed" htmlFor="res-bed" error={errors.bedId?.message} hint={freeBeds.error ? "The free beds could not load." : "Leave as any bed to hold only the type."}>
            <Select id="res-bed" className="font-mono" {...register("bedId")}>
              <option value="">Any free bed of this type</option>
              {beds.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} · {b.wardName}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Planned admission date" htmlFor="res-date" required error={errors.plannedDate?.message}>
            <DatePicker id="res-date" min={todayIn(hospital.timezone)} invalid={!!errors.plannedDate} {...register("plannedDate")} />
          </Field>
          <Field label="Hold until (optional)" htmlFor="res-expires" error={errors.expiresAt?.message} hint="Empty: the end of the planned day">
            <DateTimePicker id="res-expires" invalid={!!errors.expiresAt} {...register("expiresAt")} />
          </Field>
          <Field label="Reason" htmlFor="res-reason" required error={errors.reason?.message} className="sm:col-span-2">
            <Input id="res-reason" invalid={!!errors.reason} placeholder="e.g. Planned knee replacement" {...register("reason")} />
          </Field>
        </form>
      </div>
    </Dialog>
  );
}

function ReleaseDialog({ reservation, onClose }: { reservation: BedReservation; onClose: () => void }) {
  const release = useReleaseReservation();
  const [reason, setReason] = useState("");
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Release the hold for ${reservation.patientName}?`}
      description={reservation.bedCode ? `Bed ${reservation.bedCode} goes back to free.` : "The held bed type is no longer kept."}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Keep the hold
          </Button>
          <Button
            variant="danger"
            disabled={release.isPending}
            onClick={() =>
              release.mutate(
                { id: reservation.id, version: reservation.version, reason: reason.trim() || null },
                {
                  onSuccess: () => {
                    toast("Reservation released");
                    onClose();
                  },
                },
              )
            }
          >
            Release hold
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {release.error && (
          <Alert tone="critical" title="Not released">
            {release.error.message}
          </Alert>
        )}
        <Field label="Reason (optional)" htmlFor="release-reason">
          <Input id="release-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Surgery postponed" />
        </Field>
      </div>
    </Dialog>
  );
}

const MINUTE_MS = 60_000;
const currentMinute = () => Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS;
function everyMinute(onChange: () => void) {
  const timer = setInterval(onChange, 1000);
  return () => clearInterval(timer);
}

// Beds held for planned admissions. A held bed shows Reserved on the board; the admission uses
// the hold up, and an expired hold frees its bed on its own.
export function ReservationsPage() {
  const { hospital } = useSessionInfo();
  // Ticks each minute so the countdowns stay right on a screen left open.
  const now = useSyncExternalStore(everyMinute, currentMinute, () => 0);
  const canReserve = usePermission("beds.reserve");
  const list = useListState({ filters: { status: "HELD" as string }, sort: { key: "plannedDate", direction: "asc" } });
  const reservations = useReservations({ ...list.query, status: (list.filters.status || undefined) as BedReservationStatus | undefined });
  const [creating, setCreating] = useState(false);
  const [releasing, setReleasing] = useState<BedReservation | null>(null);

  const columns: Column<BedReservation>[] = [
    {
      key: "patient",
      header: "Patient",
      cell: (r) => (
        <span className="flex flex-col">
          <span className="font-medium">{r.patientName}</span>
          <span className="font-mono text-caption text-ink-muted">{r.mrn}</span>
        </span>
      ),
    },
    {
      key: "bed",
      header: "Bed",
      cell: (r) => (
        <span className="flex flex-col">
          {r.bedCode ? <span className="font-mono">{r.bedCode}</span> : <span>Any bed</span>}
          <span className="text-caption text-ink-muted">{r.wardName ? `${r.wardName} · ` : ""}{BED_TYPE_LABELS[r.bedType]}</span>
        </span>
      ),
    },
    { key: "plannedDate", header: "Planned for", sortKey: "plannedDate", cell: (r) => <span className="whitespace-nowrap">{formatDay(r.plannedDate)}</span> },
    {
      key: "expiresAt",
      header: "Held until",
      sortKey: "expiresAt",
      cell: (r) => {
        const left = r.status === "HELD" && now > 0 ? holdCountdown(r.expiresAt, now) : null;
        return (
          <span className="flex flex-col items-start gap-0.5">
            <span className="font-mono text-label whitespace-nowrap">{formatDateTime(r.expiresAt, hospital.timezone)}</span>
            {left && <StatusPill tone={left.soon ? "warning" : "neutral"}>{left.text}</StatusPill>}
          </span>
        );
      },
    },
    { key: "reason", header: "Reason", cell: (r) => r.reason },
    {
      key: "status",
      header: "Status",
      cell: (r) => (
        <span className="flex flex-col items-start gap-0.5">
          <StatusPill tone={RESERVATION_STATUS_INFO[r.status].tone}>{RESERVATION_STATUS_INFO[r.status].label}</StatusPill>
          {r.releaseReason && <span className="text-caption text-ink-muted">{r.releaseReason}</span>}
        </span>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Bed reservations"
        description="Beds held for planned admissions. Admitting the patient uses the hold; an expired hold frees its bed."
        actions={
          canReserve && (
            <Button onClick={() => setCreating(true)}>
              <Plus size={18} aria-hidden /> Reserve bed
            </Button>
          )
        }
      />
      <DataTable
        caption="Bed reservations"
        columns={columns}
        rows={reservations.data?.data}
        rowKey={(r) => r.id}
        loading={reservations.isPending}
        busy={reservations.isPlaceholderData}
        error={reservations.error?.message}
        emptyMessage={list.filters.status === "HELD" ? "No bed is held for a planned admission." : "No reservation matches."}
        sort={list.sort}
        onSortChange={list.setSort}
        toolbar={
          <Field label="Show" htmlFor="reservation-filter">
            <Select id="reservation-filter" className="max-w-64" value={list.filters.status} onChange={(e) => list.setFilter("status", e.target.value)}>
              <option value="">All reservations</option>
              {BED_RESERVATION_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {RESERVATION_STATUS_INFO[s].label}
                </option>
              ))}
            </Select>
          </Field>
        }
        actions={(r) =>
          canReserve && r.status === "HELD" ? (
            <Button size="sm" variant="ghost" onClick={() => setReleasing(r)}>
              Release
            </Button>
          ) : null
        }
        pagination={reservations.data && { ...reservations.data.meta, onPageChange: list.setPage }}
      />
      {creating && <ReserveDialog onClose={() => setCreating(false)} />}
      {releasing && <ReleaseDialog reservation={releasing} onClose={() => setReleasing(null)} />}
    </>
  );
}
