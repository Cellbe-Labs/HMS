"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { CalendarPlus, CalendarRange, Plus, Send } from "lucide-react";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { Card } from "@/shared/components/card";
import { ConfirmDialog } from "@/shared/components/confirm-dialog";
import { DataTable, type Column } from "@/shared/components/data-table";
import { Dialog } from "@/shared/components/dialog";
import { Checkbox, Field, Input, Select } from "@/shared/components/field";
import { DatePicker } from "@/shared/components/date-picker";
import { PageHeader } from "@/shared/components/page-header";
import { ContentSkeleton } from "@/shared/components/skeleton";
import { StatusPill } from "@/shared/components/status-pill";
import { usePermission } from "@/shared/hooks/use-permission";
import { useListState } from "@/shared/hooks/use-list-state";
import { applyApiErrors } from "@/shared/lib/forms";
import { formatDay, todayIn } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { useApplyLeave, useCreateLeaveType, useDecideLeave, useLeaveList, useLeaveTypes, useOwnBalance, useOwnLeave } from "../hooks/use-hr";
import {
  applyLeaveSchema,
  applyLeaveToBody,
  leaveDayCount,
  leaveTypeSchema,
  leaveTypeToBody,
  type ApplyLeaveFormInput,
  type ApplyLeaveFormValues,
  type LeaveTypeFormInput,
  type LeaveTypeFormValues,
} from "../schemas/hr-schemas";
import { LEAVE_STATUS_LABELS, LEAVE_STATUS_TONES, type HrLeaveApplication, type HrLeaveBalance, type LeaveStatus } from "../types";
import { SectionCard } from "./section-card";

// "1 day", "0.5 day", "3 days".
export const daysLabel = (n: number) => `${n} ${n === 1 || n === 0.5 ? "day" : "days"}`;

const period = (l: HrLeaveApplication) => (l.fromDate === l.toDate ? `${formatDay(l.fromDate)}${l.halfDay ? " (half day)" : ""}` : `${formatDay(l.fromDate)} to ${formatDay(l.toDate)}`);

// The apply-for-leave form. `inline` puts it on the page with its own button and clears it after
// applying; otherwise it sits in ApplyLeaveDialog, whose footer submits it.
export function ApplyLeaveForm({ balances, onApplied, inline = false }: { balances?: HrLeaveBalance["balances"]; onApplied?: () => void; inline?: boolean }) {
  const types = useLeaveTypes();
  const apply = useApplyLeave();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    reset,
    control,
    formState: { errors },
  } = useForm<ApplyLeaveFormInput, unknown, ApplyLeaveFormValues>({
    resolver: zodResolver(applyLeaveSchema),
    defaultValues: { leaveTypeId: "", fromDate: "", toDate: "", halfDay: false, reason: "" },
  });
  const [typeId, fromDate, toDate, halfDay] = useWatch({ control, name: ["leaveTypeId", "fromDate", "toDate", "halfDay"] });
  const singleDay = !!fromDate && fromDate === toDate;
  const days = leaveDayCount(fromDate, toDate, halfDay && singleDay);
  const balance = balances?.find((b) => b.leaveType.id === typeId);
  const over = days !== null && balance?.remaining != null && days > balance.remaining;
  const submit = handleSubmit((values) => {
    setFormError(null);
    apply.mutate(applyLeaveToBody(values), {
      onSuccess: (l) => {
        toast(`Leave applied for ${daysLabel(l.days)}, waiting for approval`);
        if (inline) reset();
        onApplied?.();
      },
      onError: (error) => setFormError(applyApiErrors(error, setError, ["leaveTypeId", "fromDate", "toDate", "halfDay", "reason"])),
    });
  });
  return (
    <form id="leave-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
      {formError && (
        <Alert tone="warning" title="Leave not applied for">
          {formError}
        </Alert>
      )}
      <Field label="Leave type" htmlFor="leave-type" required error={errors.leaveTypeId?.message}>
        <Select id="leave-type" invalid={!!errors.leaveTypeId} {...register("leaveTypeId")}>
          <option value="">Choose</option>
          {(types.data ?? [])
            .filter((t) => t.isActive)
            .map((t) => {
              const left = balances?.find((b) => b.leaveType.id === t.id)?.remaining;
              return (
                <option key={t.id} value={t.id}>
                  {t.name}
                  {t.isPaid ? (left != null ? ` (${daysLabel(left)} left)` : "") : " (unpaid)"}
                </option>
              );
            })}
        </Select>
      </Field>
      <div className={`grid gap-4 ${inline ? "sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2" : "sm:grid-cols-2"}`}>
        <Field label="From" htmlFor="leave-from" required error={errors.fromDate?.message}>
          <DatePicker
            id="leave-from"
            className="font-mono"
            invalid={!!errors.fromDate}
            {...register("fromDate", {
              // A single day is the usual case: fill the last day in too.
              onChange: (e) => {
                if (!toDate || toDate < e.target.value) setValue("toDate", e.target.value);
              },
            })}
          />
        </Field>
        <Field label="To" htmlFor="leave-to" required error={errors.toDate?.message}>
          <DatePicker id="leave-to" className="font-mono" min={fromDate || undefined} invalid={!!errors.toDate} {...register("toDate")} />
        </Field>
      </div>
      <Checkbox id="leave-half" label="Half day" description={singleDay ? "Counts as 0.5 day." : "Only for a single day."} disabled={!singleDay} {...register("halfDay")} />
      {errors.halfDay?.message && <p className="text-caption text-critical">{errors.halfDay.message}</p>}
      <p aria-live="polite" className={`rounded-md border px-3 py-2 text-label ${over ? "border-warning bg-warning-soft text-warning" : "border-border bg-surface-sunken text-ink"}`}>
        {days === null ? (
          "Choose the dates to see how many days this counts."
        ) : (
          <>
            This counts as <span className="font-mono font-semibold">{daysLabel(days)}</span>
            {balance?.remaining != null && (
              <>
                {" "}of {balance.leaveType.name}; <span className="font-mono">{daysLabel(balance.remaining)}</span> left
                {over ? ". That is more than you have left." : "."}
              </>
            )}
          </>
        )}
      </p>
      <Field label="Reason (optional)" htmlFor="leave-reason">
        <Input id="leave-reason" {...register("reason")} />
      </Field>
      {inline && (
        <Button type="submit" disabled={apply.isPending} className="self-start">
          <Send size={20} aria-hidden /> Apply for leave
        </Button>
      )}
    </form>
  );
}

export function ApplyLeaveDialog({ onClose, balances }: { onClose: () => void; balances?: HrLeaveBalance["balances"] }) {
  const apply = useApplyLeave();
  return (
    <Dialog
      open
      onClose={onClose}
      title="Apply for leave"
      description="Your application waits for approval by HR or your head of department."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="leave-form" disabled={apply.isPending}>
            Apply for leave
          </Button>
        </>
      }
    >
      <ApplyLeaveForm balances={balances} onApplied={onClose} />
    </Dialog>
  );
}
function AddLeaveTypeDialog({ onClose }: { onClose: () => void }) {
  const create = useCreateLeaveType();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<LeaveTypeFormInput, unknown, LeaveTypeFormValues>({ resolver: zodResolver(leaveTypeSchema), defaultValues: { code: "", name: "", yearlyQuota: "", isPaid: true, eligibleSex: "ANY" } });
  const submit = handleSubmit((values) =>
    create.mutate(leaveTypeToBody(values), {
      onSuccess: (t) => {
        toast(`Leave type ${t.name} added`);
        onClose();
      },
      onError: (error) => setFormError(applyApiErrors(error, setError, ["code", "name", "yearlyQuota"])),
    }),
  );
  return (
    <Dialog
      open
      onClose={onClose}
      title="Add leave type"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="leave-type-form" disabled={create.isPending}>
            Add leave type
          </Button>
        </>
      }
    >
      <form id="leave-type-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        {formError && (
          <Alert tone="warning" title="Leave type not added">
            {formError}
          </Alert>
        )}
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Code" htmlFor="lt-code" required error={errors.code?.message}>
            <Input id="lt-code" className="font-mono" invalid={!!errors.code} {...register("code")} />
          </Field>
          <Field label="Name" htmlFor="lt-name" required error={errors.name?.message} className="sm:col-span-2">
            <Input id="lt-name" invalid={!!errors.name} {...register("name")} />
          </Field>
        </div>
        <Field label="Days a year" htmlFor="lt-quota" required error={errors.yearlyQuota?.message}>
          <Input id="lt-quota" inputMode="numeric" className="font-mono" invalid={!!errors.yearlyQuota} {...register("yearlyQuota")} />
        </Field>
        <Field label="Who can use it" htmlFor="lt-sex">
          <Select id="lt-sex" {...register("eligibleSex")}>
            <option value="ANY">Everyone</option>
            <option value="FEMALE">Women only (maternity)</option>
            <option value="MALE">Men only (paternity)</option>
          </Select>
        </Field>
        <Checkbox id="lt-paid" label="Paid leave" description="Unpaid leave reduces the month's salary." {...register("isPaid")} />
      </form>
    </Dialog>
  );
}

export function LeavePage() {
  const canApprove = usePermission("hr.leave.approve");
  const list = useListState({ filters: { status: "PENDING" } });
  const leave = useLeaveList({ page: list.page, pageSize: 25, sort: list.query.sort, status: (list.filters.status || undefined) as LeaveStatus | undefined });
  const types = useLeaveTypes();
  const decide = useDecideLeave();
  const [addingType, setAddingType] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const act = (l: HrLeaveApplication, decision: "approve" | "reject" | "cancel") => {
    setError(null);
    decide.mutate({ id: l.id, decision, version: l.version }, { onSuccess: () => toast(`Leave ${decision === "approve" ? "approved" : decision === "reject" ? "rejected" : "cancelled"}`), onError: (e) => setError(e.message) });
  };
  const columns: Column<HrLeaveApplication>[] = [
    { key: "staff", header: "Staff", cell: (l) => <span className="font-medium">{l.staff.name ?? "—"}</span> },
    { key: "type", header: "Type", cell: (l) => l.leaveType.name },
    { key: "when", header: "When", sortKey: "fromDate", cell: (l) => <span className="font-mono">{period(l)}</span> },
    { key: "days", header: "Days", numeric: true, cell: (l) => l.days },
    { key: "reason", header: "Reason", cell: (l) => l.reason ?? "—" },
    { key: "status", header: "Status", cell: (l) => <StatusPill tone={LEAVE_STATUS_TONES[l.status]}>{LEAVE_STATUS_LABELS[l.status]}</StatusPill> },
  ];
  return (
    <>
      <PageHeader
        title="Leave"
        description="Applications to approve. Nobody can approve their own leave."
        actions={
          canApprove && (
            <Button variant="secondary" onClick={() => setAddingType(true)}>
              <Plus size={18} aria-hidden /> Add leave type
            </Button>
          )
        }
      />
      {error && (
        <Alert tone="warning" title="Not changed">
          {error}
        </Alert>
      )}
      <DataTable
        caption="Leave applications"
        columns={columns}
        rows={leave.data?.data}
        rowKey={(l) => l.id}
        loading={leave.isPending}
        busy={leave.isPlaceholderData}
        error={leave.error?.message}
        emptyMessage="No leave applications."
        sort={list.sort}
        onSortChange={list.setSort}
        toolbar={
          <Field label="Status" htmlFor="leave-filter">
            <Select id="leave-filter" value={list.filters.status} onChange={(e) => list.setFilter("status", e.target.value)}>
              <option value="">All</option>
              {Object.entries(LEAVE_STATUS_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>
        }
        actions={(l) =>
          canApprove && (l.status === "PENDING" || l.status === "APPROVED") ? (
            <div className="flex gap-2">
              {l.status === "PENDING" && (
                <>
                  <Button size="sm" onClick={() => act(l, "approve")} disabled={decide.isPending}>
                    Approve
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => act(l, "reject")} disabled={decide.isPending}>
                    Reject
                  </Button>
                </>
              )}
              <Button size="sm" variant="ghost" onClick={() => act(l, "cancel")} disabled={decide.isPending}>
                Cancel leave
              </Button>
            </div>
          ) : null
        }
        pagination={leave.data && { ...leave.data.meta, onPageChange: list.setPage }}
      />
      <Card title="Leave types">
        <ul className="flex flex-col gap-1 text-label">
          {(types.data ?? []).map((t) => (
            <li key={t.id}>
              <span className="font-mono">{t.code}</span> {t.name}: {t.yearlyQuota} days a year{t.isPaid ? "" : ", unpaid"}
              {t.isActive ? "" : " (inactive)"}
            </li>
          ))}
        </ul>
      </Card>
      {addingType && <AddLeaveTypeDialog onClose={() => setAddingType(false)} />}
    </>
  );
}

// One leave type's balance for the year: used and left, with a bar (word and number, never colour alone).
function BalanceTile({ b }: { b: HrLeaveBalance["balances"][number] }) {
  const paid = b.remaining !== null;
  const usedShare = paid && b.quota > 0 ? Math.min(1, (b.used + b.pending) / b.quota) : 0;
  const out = paid && b.remaining! <= 0;
  return (
    <li className="flex flex-col gap-2 rounded-md border border-border bg-surface p-4">
      <div className="flex items-baseline justify-between gap-2">
        <span className="min-w-0 truncate font-medium">{b.leaveType.name}</span>
        <span className="rounded-sm bg-surface-sunken px-1.5 font-mono text-caption text-ink-muted">{b.leaveType.code}</span>
      </div>
      {paid ? (
        <>
          <p className="flex items-baseline gap-1.5">
            <span className={`font-mono text-[28px] leading-[34px] font-medium ${out ? "text-critical" : "text-ink"}`}>{b.remaining}</span>{" "}
            <span className="text-label text-ink-muted">of {b.quota} left</span>
          </p>
          <div aria-hidden className="h-1.5 overflow-hidden rounded-pill bg-surface-sunken">
            <div className={`h-full rounded-pill ${out ? "bg-critical" : "bg-primary"}`} style={{ width: `${usedShare * 100}%` }} />
          </div>
        </>
      ) : (
        <p className="text-label text-ink-muted">Unpaid: no yearly limit, reduces the month&apos;s salary</p>
      )}
      <p className="mt-auto text-caption text-ink-muted">
        Used <span className="font-mono text-ink">{b.used}</span>
        {b.pending > 0 && (
          <>
            , waiting <span className="font-mono text-ink">{b.pending}</span>
          </>
        )}
      </p>
    </li>
  );
}

// The logged-in staff member's balance, the apply form beside their applications.
export function MyLeaveCard() {
  const { hospital } = useSessionInfo();
  const year = Number(todayIn(hospital.timezone).slice(0, 4));
  const balance = useOwnBalance(year);
  const [page, setPage] = useState(1);
  const mine = useOwnLeave({ page, pageSize: 10 });
  const decide = useDecideLeave();
  const [cancelling, setCancelling] = useState<HrLeaveApplication | null>(null);
  const balances = balance.data?.balances ?? [];
  const columns: Column<HrLeaveApplication>[] = [
    {
      key: "type",
      header: "Leave",
      cell: (l) => (
        <span className="flex flex-col">
          <span className="font-medium">{l.leaveType.name}</span>
          {l.reason && <span className="text-caption text-ink-muted">{l.reason}</span>}
        </span>
      ),
    },
    { key: "when", header: "When", cell: (l) => <span className="font-mono text-label">{period(l)}</span> },
    { key: "days", header: "Days", numeric: true, cell: (l) => l.days },
    {
      key: "status",
      header: "Status",
      cell: (l) => (
        <span className="flex flex-col items-start gap-1">
          <StatusPill tone={LEAVE_STATUS_TONES[l.status]}>{LEAVE_STATUS_LABELS[l.status]}</StatusPill>
          {l.decidedByName && <span className="text-caption text-ink-muted">{`${l.decidedByName}${l.decisionNote ? `: ${l.decisionNote}` : ""}`}</span>}
        </span>
      ),
    },
  ];
  return (
    <SectionCard icon={CalendarRange} title={`My leave ${year}`} description="Applications wait for approval by HR or your head of department.">
      {balance.isError ? (
        <Alert tone="warning" title="Balance could not load">
          {balance.error.message}
        </Alert>
      ) : balance.isPending ? (
        <ContentSkeleton />
      ) : balances.length === 0 ? (
        <p className="text-ink-muted">No leave types are set up yet. Ask HR.</p>
      ) : (
        <ul aria-label="Leave balance" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {balances.map((b) => (
            <BalanceTile key={b.leaveType.id} b={b} />
          ))}
        </ul>
      )}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-2 lg:order-first">
          <h3 className="text-body font-semibold">My applications</h3>
          <DataTable
            caption="My leave applications"
            columns={columns}
            rows={mine.data?.data}
            rowKey={(l) => l.id}
            loading={mine.isPending}
            busy={mine.isPlaceholderData}
            error={mine.error?.message}
            emptyMessage="You have not applied for leave."
            actions={(l) =>
              l.status === "PENDING" || l.status === "APPROVED" ? (
                <Button size="sm" variant="ghost" onClick={() => setCancelling(l)}>
                  Cancel leave
                </Button>
              ) : null
            }
            pagination={mine.data && { ...mine.data.meta, onPageChange: setPage }}
          />
        </div>
        <section aria-labelledby="apply-leave-title" className="order-first flex flex-col gap-4 rounded-md border border-border bg-surface-sunken/40 p-4 lg:order-none">
          <h3 id="apply-leave-title" className="inline-flex items-center gap-2 text-body font-semibold">
            <CalendarPlus size={20} aria-hidden className="text-primary" /> Apply for leave
          </h3>
          <ApplyLeaveForm balances={balances} inline />
        </section>
      </div>
      <ConfirmDialog
        open={cancelling !== null}
        onClose={() => {
          decide.reset();
          setCancelling(null);
        }}
        title="Cancel this leave?"
        confirmLabel="Cancel leave"
        cancelLabel="Keep leave"
        tone="danger"
        pending={decide.isPending}
        error={decide.error?.message}
        errorTitle="Not cancelled"
        onConfirm={() =>
          cancelling &&
          decide.mutate(
            { id: cancelling.id, decision: "cancel", version: cancelling.version },
            {
              onSuccess: () => {
                toast("Leave cancelled");
                setCancelling(null);
              },
            },
          )
        }
      >
        {cancelling && `${cancelling.leaveType.name}, ${period(cancelling)}. The days go back to your balance.`}
      </ConfirmDialog>
    </SectionCard>
  );
}
