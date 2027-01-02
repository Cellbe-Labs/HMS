"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ChevronDown, ChevronUp, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Controller, useForm, type Control } from "react-hook-form";
import { DepartmentPicker } from "@/features/settings";
import { Alert } from "@/shared/components/alert";
import { Button, buttonClass } from "@/shared/components/button";
import { Combobox } from "@/shared/components/combobox";
import { DataTable, type Column } from "@/shared/components/data-table";
import { Dialog } from "@/shared/components/dialog";
import { Field, Input, Select, Textarea } from "@/shared/components/field";
import { DatePicker } from "@/shared/components/date-picker";
import { Tabs } from "@/shared/components/tabs";
import { PageHeader } from "@/shared/components/page-header";
import { SearchInput } from "@/shared/components/search-input";
import { StatusPill } from "@/shared/components/status-pill";
import { useDebouncedValue } from "@/shared/hooks/use-debounced-value";
import { usePermission } from "@/shared/hooks/use-permission";
import { useListState } from "@/shared/hooks/use-list-state";
import { applyApiErrors } from "@/shared/lib/forms";
import { formatDay, formatPhone } from "@/shared/lib/format";
import { toast } from "@/shared/lib/toast";
import { useCampaigns, useChangeLeadStatus, useCreateLead, useCreateTask, useLeads, useReferralSources, useTasks } from "../hooks/use-crm";
import { leadSchema, leadToBody, lostSchema, taskSchema, type LeadFormInput, type LeadFormValues, type TaskFormInput, type TaskFormValues } from "../schemas/crm-schemas";
import { LEAD_NEXT, LEAD_SOURCES, LEAD_STATUS_LABELS, LEAD_STATUS_TONES, LEAD_STATUSES, SOURCE_LABELS, type CrmLead, type LeadSource, type LeadStatus } from "../types";
import { AssigneeSelect } from "./assignee-select";
import { TasksPanel } from "./tasks-page";
import { useTabParam } from "@/shared/hooks/use-tab-param";

// Campaigns and referral sources can grow past one page, so they are searched on the server.
function CampaignPicker({ control }: { control: Control<LeadFormInput, unknown, LeadFormValues> }) {
  const [search, setSearch] = useState("");
  const term = useDebouncedValue(search.trim());
  const campaigns = useCampaigns({ page: 1, pageSize: 20, search: term || undefined });
  return (
    <Controller
      control={control}
      name="campaignId"
      render={({ field }) => (
        <Combobox
          id="lead-campaign"
          loading={campaigns.isPending} error={campaigns.error?.message}
          placeholder="Type a campaign name"
          emptyMessage={campaigns.isError ? "Campaigns could not load." : "No campaign matches."}
          onSearchChange={setSearch}
          options={[{ value: "", label: "None" }, ...(campaigns.data?.data ?? []).map((c) => ({ value: c.id, label: c.name }))]}
          {...field}
        />
      )}
    />
  );
}

function ReferralSourcePicker({ control }: { control: Control<LeadFormInput, unknown, LeadFormValues> }) {
  const [search, setSearch] = useState("");
  const term = useDebouncedValue(search.trim());
  const sources = useReferralSources({ page: 1, pageSize: 20, activeOnly: "true", search: term || undefined });
  return (
    <Controller
      control={control}
      name="referralSourceId"
      render={({ field }) => (
        <Combobox
          id="lead-ref"
          loading={sources.isPending} error={sources.error?.message}
          placeholder="Type a name or clinic"
          emptyMessage={sources.isError ? "Referral sources could not load." : "No referral source matches."}
          onSearchChange={setSearch}
          options={[{ value: "", label: "None" }, ...(sources.data?.data ?? []).map((s) => ({ value: s.id, label: s.name, caption: s.organisation ?? undefined }))]}
          {...field}
        />
      )}
    />
  );
}

export function NewLeadDialog({ onClose }: { onClose: () => void }) {
  const create = useCreateLead();
  const [formError, setFormError] = useState<string | null>(null);
  // Name, phone and source are enough to log a call; the rest sits under "More details".
  const [more, setMore] = useState(false);
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<LeadFormInput, unknown, LeadFormValues>({
    resolver: zodResolver(leadSchema),
    defaultValues: { fullName: "", phone: "", source: "", interest: "", departmentId: "", campaignId: "", referralSourceId: "", ownerId: "", nextFollowUpOn: "", note: "" },
  });
  const submit = handleSubmit((values) => {
    setFormError(null);
    create.mutate(leadToBody(values), {
      onSuccess: () => {
        toast("Enquiry logged");
        onClose();
      },
      onError: (error) => setFormError(applyApiErrors(error, setError, ["fullName", "phone", "source", "nextFollowUpOn"])),
    });
  });
  return (
    <Dialog
      open
      onClose={onClose}
      title="Log enquiry"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="lead-form" disabled={create.isPending}>
            Log enquiry
          </Button>
        </>
      }
    >
      <form id="lead-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        {formError && (
          <Alert tone="warning" title="Enquiry not logged">
            {formError}
          </Alert>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Caller name" htmlFor="lead-name" required error={errors.fullName?.message}>
            <Input id="lead-name" autoComplete="off" invalid={!!errors.fullName} {...register("fullName")} />
          </Field>
          <Field label="Phone" htmlFor="lead-phone" required error={errors.phone?.message}>
            <Input id="lead-phone" inputMode="tel" className="font-mono" invalid={!!errors.phone} {...register("phone")} />
          </Field>
          <Field label="Source" htmlFor="lead-source" required error={errors.source?.message}>
            <Select id="lead-source" invalid={!!errors.source} {...register("source")}>
              <option value="">Choose</option>
              {LEAD_SOURCES.map((s) => (
                <option key={s} value={s}>
                  {SOURCE_LABELS[s]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <button
          type="button"
          className="inline-flex w-fit cursor-pointer items-center gap-1 text-label font-medium text-primary hover:underline"
          aria-expanded={more}
          onClick={() => setMore((v) => !v)}
        >
          {more ? <ChevronUp size={16} aria-hidden /> : <ChevronDown size={16} aria-hidden />} More details
        </button>
        {more && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Interested in" htmlFor="lead-interest" hint="Service or treatment">
            <Input id="lead-interest" {...register("interest")} />
          </Field>
          <Field label="Department" htmlFor="lead-dept">
            <Controller
              control={control}
              name="departmentId"
              render={({ field }) => (
                <DepartmentPicker id="lead-dept" noneLabel="None" value={field.value ?? ""} onChange={field.onChange} onBlur={field.onBlur} name={field.name} ref={field.ref} />
              )}
            />
          </Field>
          <Field label="Campaign" htmlFor="lead-campaign">
            <CampaignPicker control={control} />
          </Field>
          <Field label="Referred by" htmlFor="lead-ref">
            <ReferralSourcePicker control={control} />
          </Field>
          <Field label="Owner" htmlFor="lead-owner">
            <AssigneeSelect id="lead-owner" emptyLabel="Me" {...register("ownerId")} />
          </Field>
          <Field label="Call back on" htmlFor="lead-follow" error={errors.nextFollowUpOn?.message}>
            <DatePicker id="lead-follow" className="font-mono" {...register("nextFollowUpOn")} />
          </Field>
            </div>
          <Field label="Note (optional)" htmlFor="lead-note">
            <Textarea id="lead-note" rows={2} {...register("note")} />
          </Field>
          </>
        )}
      </form>
    </Dialog>
  );
}

function LostDialog({ lead, onClose }: { lead: CrmLead; onClose: () => void }) {
  const change = useChangeLeadStatus();
  const [formError, setFormError] = useState<string | null>(null);
  const { register, handleSubmit, formState: { errors } } = useForm({ resolver: zodResolver(lostSchema), defaultValues: { lostReason: "" } });
  const submit = handleSubmit(({ lostReason }) =>
    change.mutate(
      { id: lead.id, body: { version: lead.version, status: "LOST", lostReason, patientId: null } },
      { onSuccess: () => (toast("Enquiry marked lost"), onClose()), onError: (e) => setFormError(e.message) },
    ),
  );
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Mark lost: ${lead.fullName}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="lost-form" disabled={change.isPending}>
            Mark lost
          </Button>
        </>
      }
    >
      <form id="lost-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        {formError && <Alert tone="warning" title="Not saved">{formError}</Alert>}
        <Field label="Reason" htmlFor="lost-reason" required error={errors.lostReason?.message}>
          <Input id="lost-reason" invalid={!!errors.lostReason} {...register("lostReason")} />
        </Field>
      </form>
    </Dialog>
  );
}

export function AddFollowUpDialog({ lead, onClose }: { lead: CrmLead; onClose: () => void }) {
  const create = useCreateTask();
  const [formError, setFormError] = useState<string | null>(null);
  const { register, handleSubmit, formState: { errors } } = useForm<TaskFormInput, unknown, TaskFormValues>({ resolver: zodResolver(taskSchema), defaultValues: { dueOn: "", note: "", ownerId: "" } });
  const submit = handleSubmit((v) =>
    create.mutate({ leadId: lead.id, ...v }, { onSuccess: () => (toast("Call-back added"), onClose()), onError: (e) => setFormError(e.message) }),
  );
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Add call-back: ${lead.fullName}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="task-form" disabled={create.isPending}>
            Add call-back
          </Button>
        </>
      }
    >
      <form id="task-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        {formError && <Alert tone="warning" title="Not saved">{formError}</Alert>}
        <Field label="Due on" htmlFor="task-due" required error={errors.dueOn?.message}>
          <DatePicker id="task-due" className="font-mono" invalid={!!errors.dueOn} {...register("dueOn")} />
        </Field>
        <Field label="Owner" htmlFor="task-owner">
          <AssigneeSelect id="task-owner" emptyLabel="The enquiry's owner" {...register("ownerId")} />
        </Field>
        <Field label="What to do (optional)" htmlFor="task-note">
          <Input id="task-note" {...register("note")} />
        </Field>
      </form>
    </Dialog>
  );
}

const NEXT_ACTION: Partial<Record<LeadStatus, string>> = { CONTACTED: "Mark contacted", APPOINTMENT_BOOKED: "Appointment booked", CONVERTED: "Mark converted" };

function AllEnquiries() {
  // The front desk logs and moves enquiries too.
  const canManageCrm = usePermission("crm.manage");
  const canLogEnquiries = usePermission("crm.enquiries.manage");
  const canManage = canManageCrm || canLogEnquiries;
  const list = useListState({ filters: { status: "", source: "" } });
  const leads = useLeads({ ...list.query, status: (list.filters.status || undefined) as LeadStatus | undefined, source: (list.filters.source || undefined) as LeadSource | undefined });
  const change = useChangeLeadStatus();
  const [losing, setLosing] = useState<CrmLead | null>(null);
  const [following, setFollowing] = useState<CrmLead | null>(null);

  const move = (lead: CrmLead, status: "CONTACTED" | "APPOINTMENT_BOOKED" | "CONVERTED") =>
    change.mutate({ id: lead.id, body: { version: lead.version, status, lostReason: null, patientId: null } }, { onSuccess: () => toast(`Enquiry: ${LEAD_STATUS_LABELS[status]}`), onError: (e) => toast(e.message) });

  const columns: Column<CrmLead>[] = [
    {
      key: "name",
      header: "Caller",
      sortKey: "fullName",
      cell: (l) => (
        <span className="flex flex-col">
          <span className="font-medium">{l.fullName}</span>
          <span className="font-mono text-caption text-ink-muted">{formatPhone(l.phone)}</span>
        </span>
      ),
    },
    { key: "source", header: "Source", cell: (l) => SOURCE_LABELS[l.source] + (l.referralSource ? `: ${l.referralSource.name}` : l.campaign ? `: ${l.campaign.name}` : "") },
    { key: "interest", header: "Interest", cell: (l) => [l.interest, l.department?.name].filter(Boolean).join(", ") || "Not given" },
    {
      key: "status",
      header: "Status",
      cell: (l) => (
        <span className="flex flex-col items-start gap-0.5">
          <StatusPill tone={LEAD_STATUS_TONES[l.status]}>{LEAD_STATUS_LABELS[l.status]}</StatusPill>
          {l.lostReason && <span className="text-caption text-ink-muted">{l.lostReason}</span>}
        </span>
      ),
    },
    { key: "owner", header: "Owner", cell: (l) => l.owner?.name ?? "Nobody" },
    { key: "follow", header: "Call back", sortKey: "nextFollowUpOn", cell: (l) => <span className="font-mono text-label">{formatDay(l.nextFollowUpOn)}</span> },
  ];

  return (
    <>
      <DataTable
        caption="Enquiries"
        columns={columns}
        rows={leads.data?.data}
        rowKey={(l) => l.id}
        loading={leads.isPending}
        busy={leads.isPlaceholderData}
        error={leads.error?.message}
        emptyMessage={list.debouncedSearch || list.filters.status || list.filters.source ? "No enquiry matches." : "No calls yet. Press Log enquiry when someone phones."}
        sort={list.sort}
        onSortChange={list.setSort}
        toolbar={
          <div className="flex flex-wrap items-end gap-3">
            <SearchInput label="Find an enquiry" placeholder="Name or phone" value={list.search} onChange={list.setSearch} />
            <Field label="Status" htmlFor="lead-filter-status">
              <Select id="lead-filter-status" value={list.filters.status} onChange={(e) => list.setFilter("status", e.target.value)}>
                <option value="">All</option>
                {LEAD_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {LEAD_STATUS_LABELS[s]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Source" htmlFor="lead-filter-source">
              <Select id="lead-filter-source" value={list.filters.source} onChange={(e) => list.setFilter("source", e.target.value)}>
                <option value="">All</option>
                {LEAD_SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {SOURCE_LABELS[s]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        }
        actions={(l) =>
          canManage && LEAD_NEXT[l.status].length > 0 ? (
            <span className="flex flex-wrap gap-2">
              {!l.patientId && (
                <Link href={`/patients/new?${new URLSearchParams({ name: l.fullName, phone: l.phone })}`} className={buttonClass("secondary", "sm")}>
                  Register and book
                </Link>
              )}
              {LEAD_NEXT[l.status]
                .filter((s): s is "CONTACTED" | "APPOINTMENT_BOOKED" | "CONVERTED" => s !== "LOST")
                .slice(0, 1)
                .map((s) => (
                  <Button key={s} size="sm" variant="secondary" disabled={change.isPending} onClick={() => move(l, s)}>
                    {NEXT_ACTION[s]}
                  </Button>
                ))}
              <Button size="sm" variant="secondary" onClick={() => setFollowing(l)}>
                Add call-back
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setLosing(l)}>
                Mark lost
              </Button>
            </span>
          ) : null
        }
        pagination={leads.data && { ...leads.data.meta, onPageChange: list.setPage }}
      />
      {losing && <LostDialog lead={losing} onClose={() => setLosing(null)} />}
      {following && <AddFollowUpDialog lead={following} onClose={() => setFollowing(null)} />}
    </>
  );
}

type EnquiryTab = "all" | "due";

// One Enquiries page: every enquiry, and the call-backs due today.
export function LeadsPage({ initialTab = "all" }: { initialTab?: EnquiryTab }) {
  const canManageCrm = usePermission("crm.manage");
  const canLogEnquiries = usePermission("crm.enquiries.manage");
  const canManage = canManageCrm || canLogEnquiries;
  const [tab, setTab] = useTabParam<EnquiryTab>(initialTab, ["all", "due"]);
  const [creating, setCreating] = useState(false);
  const due = useTasks({ page: 1, pageSize: 1, due: "TODAY" }).data?.meta.total;
  return (
    <>
      <PageHeader
        title="Enquiries"
        description="Calls, walk-ins, the website, camps and referrals, where each one stands, and the call-backs due."
        actions={
          canManage && (
            <Button onClick={() => setCreating(true)}>
              <Plus size={18} aria-hidden /> Log enquiry
            </Button>
          )
        }
      />
      <Tabs
        label="Enquiries"
        active={tab}
        onChange={setTab}
        tabs={[
          { key: "all", label: "All", content: <AllEnquiries /> },
          { key: "due", label: due ? `Due today (${due})` : "Due today", content: <TasksPanel /> },
        ]}
      />
      {creating && <NewLeadDialog onClose={() => setCreating(false)} />}
    </>
  );
}
