"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { DataTable, type Column } from "@/shared/components/data-table";
import { Dialog } from "@/shared/components/dialog";
import { Field, Select, Textarea } from "@/shared/components/field";
import { StatusPill } from "@/shared/components/status-pill";
import { usePermission } from "@/shared/hooks/use-permission";
import { useListState } from "@/shared/hooks/use-list-state";
import { formatDay, formatPhone } from "@/shared/lib/format";
import { toast } from "@/shared/lib/toast";
import { useCompleteTask, useTasks } from "../hooks/use-crm";
import { outcomeSchema } from "../schemas/crm-schemas";
import type { CrmTask } from "../types";
import { AssigneeSelect } from "./assignee-select";

function OutcomeDialog({ task, onClose }: { task: CrmTask; onClose: () => void }) {
  const complete = useCompleteTask();
  const [formError, setFormError] = useState<string | null>(null);
  const { register, handleSubmit, formState: { errors } } = useForm({ resolver: zodResolver(outcomeSchema), defaultValues: { outcome: "" } });
  const submit = handleSubmit(({ outcome }) =>
    complete.mutate({ id: task.id, version: task.version, outcome }, { onSuccess: () => (toast("Call-back done"), onClose()), onError: (e) => setFormError(e.message) }),
  );
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Call-back: ${task.lead.fullName}`}
      description={task.note ?? undefined}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="outcome-form" disabled={complete.isPending}>
            Record outcome
          </Button>
        </>
      }
    >
      <form id="outcome-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        {formError && <Alert tone="warning" title="Not saved">{formError}</Alert>}
        <Field label="Outcome" htmlFor="task-outcome" required error={errors.outcome?.message}>
          <Textarea id="task-outcome" rows={3} invalid={!!errors.outcome} {...register("outcome")} />
        </Field>
      </form>
    </Dialog>
  );
}

// The call-backs tab of the Enquiries page: calls due today, overdue and done.
export function TasksPanel() {
  const canManageCrm = usePermission("crm.manage");
  const canLogEnquiries = usePermission("crm.enquiries.manage");
  const canManage = canManageCrm || canLogEnquiries;
  const list = useListState({ filters: { due: "TODAY", owner: "mine" } });
  const tasks = useTasks({
    page: list.page,
    pageSize: 25,
    due: list.filters.due as "TODAY" | "OVERDUE" | "OPEN" | "DONE",
    mine: list.filters.owner === "mine" ? "true" : undefined,
    ownerId: list.filters.owner && list.filters.owner !== "mine" ? list.filters.owner : undefined,
  });
  const [doing, setDoing] = useState<CrmTask | null>(null);

  const columns: Column<CrmTask>[] = [
    { key: "due", header: "Due", cell: (t) => (
      <span className="flex flex-col items-start gap-0.5">
        <span className="font-mono text-label">{formatDay(t.dueOn)}</span>
        {t.overdue && <StatusPill tone="warning">Overdue</StatusPill>}
      </span>
    ) },
    { key: "lead", header: "Enquiry", cell: (t) => (
      <span className="flex flex-col">
        <span className="font-medium">{t.lead.fullName}</span>
        <span className="font-mono text-caption text-ink-muted">{formatPhone(t.lead.phone)}</span>
      </span>
    ) },
    { key: "note", header: "To do", cell: (t) => t.note ?? "Call back" },
    { key: "owner", header: "Owner", cell: (t) => t.owner.name ?? "Unnamed user" },
    { key: "outcome", header: "Outcome", cell: (t) => (t.status === "DONE" ? t.outcome : <StatusPill tone="info">Open</StatusPill>) },
  ];

  return (
    <>
      <DataTable
        caption="Call-backs"
        columns={columns}
        rows={tasks.data?.data}
        rowKey={(t) => t.id}
        loading={tasks.isPending}
        busy={tasks.isPlaceholderData}
        error={tasks.error?.message}
        emptyMessage={list.filters.due === "DONE" ? "No call-back has been done yet." : "No call-backs due. Add a call-back from an enquiry when someone asks to be called again."}
        toolbar={
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Show" htmlFor="task-filter-due">
              <Select id="task-filter-due" value={list.filters.due} onChange={(e) => list.setFilter("due", e.target.value)}>
                <option value="TODAY">Due today</option>
                <option value="OVERDUE">Overdue</option>
                <option value="OPEN">All open</option>
                <option value="DONE">Done</option>
              </Select>
            </Field>
            <Field label="Owner" htmlFor="task-filter-owner">
              <AssigneeSelect id="task-filter-owner" emptyLabel="Everyone" value={list.filters.owner} onChange={(e) => list.setFilter("owner", e.target.value)}>
                <option value="mine">Mine</option>
              </AssigneeSelect>
            </Field>
          </div>
        }
        actions={(t) =>
          canManage && t.status === "OPEN" ? (
            <Button size="sm" variant="secondary" onClick={() => setDoing(t)}>
              Record outcome
            </Button>
          ) : null
        }
        pagination={tasks.data && { ...tasks.data.meta, onPageChange: list.setPage }}
      />
      {doing && <OutcomeDialog task={doing} onClose={() => setDoing(null)} />}
    </>
  );
}
