"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Check } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { useForm, useWatch } from "react-hook-form";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { Card } from "@/shared/components/card";
import { DetailList, DetailRow } from "@/shared/components/detail-list";
import { Dialog } from "@/shared/components/dialog";
import { Field, Input, Textarea } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { ContentSkeleton } from "@/shared/components/skeleton";
import { Select } from "@/shared/components/select";
import { StatusPill } from "@/shared/components/status-pill";
import { usePermission } from "@/shared/hooks/use-permission";
import { applyApiErrors } from "@/shared/lib/forms";
import { formatDateTime, formatMoney } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { useAddAddendum, useAddItem, useAddSet, useIssuedSets, useRemoveItem, useRemoveSet, useSaveNotes, useSurgery, useSurgeryStatus, useTickChecklist } from "../hooks/use-ot";
import {
  addendumSchema,
  cancelSchema,
  itemSchema,
  notesSchema,
  notesToForm,
  surgerySetSchema,
  toItemBody,
  type ItemFormInput,
  type ItemFormValues,
  type NotesFormInput,
  type NotesFormValues,
  type SurgerySetFormValues,
} from "../schemas/ot-schemas";
import { ANAESTHESIA_LABELS, ITEM_KIND_LABELS, ITEM_KINDS, PRIORITY_LABELS, SURGERY_STATUS, type AnaesthesiaType, type OtSurgery } from "../types";

const errorText = (e: unknown) => applyApiErrors(e, () => undefined, []) ?? "Something went wrong. Try again.";

// WHO surgical safety checklist: sign in, time out, sign out, ticked in order.
function ChecklistCard({ surgery, canRecord }: { surgery: OtSurgery; canRecord: boolean }) {
  const { hospital } = useSessionInfo();
  const tick = useTickChecklist(surgery.id);
  const [error, setError] = useState<string | null>(null);
  const open = surgery.status === "SCHEDULED" || surgery.status === "IN_PROGRESS";
  const firstOpen = surgery.checklist.findIndex((p) => !p.complete);

  return (
    <Card title="Safety checklist" description="Each phase is complete before the next can be ticked.">
      {error && (
        <Alert tone="warning" title="Not saved">
          {error}
        </Alert>
      )}
      <ol className="flex flex-col gap-4">
        {surgery.checklist.map((phase, i) => {
          const locked = firstOpen !== -1 && i > firstOpen;
          return (
            <li key={phase.phase} className="flex flex-col gap-2 rounded-md border border-border p-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-semibold">{phase.label}</h3>
                {phase.complete ? <StatusPill tone="success">Complete</StatusPill> : locked ? <StatusPill tone="neutral">Waiting</StatusPill> : <StatusPill tone="info">To do</StatusPill>}
              </div>
              <ul className="flex flex-col gap-1">
                {phase.items.map((item) => {
                  const id = `chk-${item.key}`;
                  return (
                    <li key={item.key} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <input
                        id={id}
                        type="checkbox"
                        className="size-4 accent-primary"
                        checked={item.done}
                        disabled={!canRecord || !open || locked || tick.isPending}
                        onChange={(e) => {
                          setError(null);
                          tick.mutate({ surgery, item: item.key, done: e.target.checked }, { onError: (err) => setError(errorText(err)) });
                        }}
                      />
                      <label htmlFor={id} className={item.done ? "text-ink" : "text-ink-muted"}>
                        {item.label}
                      </label>
                      {item.done && (
                        <span className="text-label text-ink-muted">
                          {item.byName ?? "Staff"}, <span className="font-mono">{formatDateTime(item.at, hospital.timezone)}</span>
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

function NotesCard({ surgery, canRecord }: { surgery: OtSurgery; canRecord: boolean }) {
  const save = useSaveNotes(surgery.id);
  const [formError, setFormError] = useState<string | null>(null);
  const locked = surgery.status === "COMPLETED" || surgery.status === "CANCELLED";
  const editable = canRecord && !locked;
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isDirty },
    reset,
  } = useForm<NotesFormInput, unknown, NotesFormValues>({ resolver: zodResolver(notesSchema), values: notesToForm(surgery.notes) });

  const submit = handleSubmit((values) => {
    setFormError(null);
    save.mutate(
      { ...values, version: surgery.version },
      {
        onSuccess: (s) => {
          toast("Notes saved");
          reset(notesToForm(s.notes));
        },
        onError: (e) => setFormError(applyApiErrors(e, setError, Object.keys(values))),
      },
    );
  });

  const text = (name: keyof NotesFormInput, label: string, rows = 3) => (
    <Field label={label} htmlFor={`notes-${name}`} error={errors[name]?.message}>
      <Textarea id={`notes-${name}`} rows={rows} disabled={!editable} invalid={!!errors[name]} {...register(name)} />
    </Field>
  );
  const line = (name: keyof NotesFormInput, label: string, props: { type?: string; inputMode?: "numeric" } = {}) => (
    <Field label={label} htmlFor={`notes-${name}`} error={errors[name]?.message}>
      <Input id={`notes-${name}`} className="font-mono" disabled={!editable} invalid={!!errors[name]} {...props} {...register(name)} />
    </Field>
  );

  return (
    <Card
      title="Operation and anaesthesia notes"
      description={locked ? `Locked when the surgery closed. Written by ${surgery.notes.writtenByName ?? "staff"}; add an addendum to correct.` : "The procedure done is required before the surgery can be completed."}
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        {formError && (
          <Alert tone="warning" title="Notes not saved">
            {formError}
          </Alert>
        )}
        {text("procedureDone", "Procedure done", 4)}
        {text("findings", "Findings")}
        <div className="grid gap-4 sm:grid-cols-2">
          {text("implants", "Implants used", 2)}
          {text("complications", "Complications", 2)}
          {line("bloodLossMl", "Blood loss (ml)", { inputMode: "numeric" })}
          {line("asaGrade", "ASA grade (1 to 6)", { inputMode: "numeric" })}
          {line("airway", "Airway")}
          {line("anaesthesiaStart", "Anaesthesia start", { type: "datetime-local" })}
          {line("anaesthesiaEnd", "Anaesthesia end", { type: "datetime-local" })}
        </div>
        {text("anaesthesiaDrugs", "Anaesthesia drugs", 2)}
        {editable && (
          <div>
            <Button type="submit" disabled={!isDirty || save.isPending}>
              Save notes
            </Button>
          </div>
        )}
      </form>
    </Card>
  );
}

// Consumables and implants used. Charged to the admission's running bill when the surgery is completed.
export function ItemsCard({ surgery, canRecord }: { surgery: OtSurgery; canRecord: boolean }) {
  const add = useAddItem(surgery.id);
  const remove = useRemoveItem(surgery.id);
  const [error, setError] = useState<string | null>(null);
  const open = surgery.status === "SCHEDULED" || surgery.status === "IN_PROGRESS";
  const editable = canRecord && open;
  const empty: ItemFormInput = { kind: "CONSUMABLE", code: "", name: "", quantity: "1", price: "", implantSerial: "", implantBatch: "" };
  const form = useForm<ItemFormInput, unknown, ItemFormValues>({ resolver: zodResolver(itemSchema), defaultValues: empty });
  const errors = form.formState.errors;
  const isImplant = useWatch({ control: form.control, name: "kind" }) === "IMPLANT";
  if (!editable && surgery.items.length === 0) return null;

  return (
    <Card title="Consumables and implants" description={open ? "Charged to the running bill of the admission when the surgery is completed." : undefined}>
      {error && (
        <Alert tone="warning" title="Not saved">
          {error}
        </Alert>
      )}
      {surgery.items.length > 0 && (
        <ul className="flex flex-col divide-y divide-border">
          {surgery.items.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>
                <StatusPill tone={i.kind === "IMPLANT" ? "info" : "neutral"}>{ITEM_KIND_LABELS[i.kind]}</StatusPill> <span className="font-mono">{i.code}</span> {i.name} x {i.quantity}
                {i.implantSerial && <span className="text-label text-ink-muted"> serial <span className="font-mono">{i.implantSerial}</span></span>}
                {i.implantBatch && <span className="text-label text-ink-muted"> batch <span className="font-mono">{i.implantBatch}</span></span>}
              </span>
              <span className="flex items-center gap-3 text-label text-ink-muted">
                <span className="font-mono">{i.unitPriceMinor === null ? "No price" : formatMoney(i.unitPriceMinor * i.quantity)}</span>
                {i.billId ? <StatusPill tone="success">On the bill</StatusPill> : i.chargeNote ? <span>{i.chargeNote}</span> : null}
                {editable && (
                  <Button
                    variant="secondary"
                    disabled={remove.isPending}
                    onClick={() => {
                      setError(null);
                      remove.mutate(i.id, { onSuccess: () => toast("Item removed"), onError: (e) => setError(errorText(e)) });
                    }}
                  >
                    Remove item
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {editable && (
        <form
          noValidate
          className="flex flex-col gap-3"
          onSubmit={form.handleSubmit((values) => {
            setError(null);
            add.mutate(toItemBody(values), {
              onSuccess: () => {
                toast("Item added");
                form.reset(empty);
              },
              onError: (e) => setError(errorText(e)),
            });
          })}
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Kind" htmlFor="item-kind">
              <Select id="item-kind" {...form.register("kind")}>
                {ITEM_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {ITEM_KIND_LABELS[k]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Code" htmlFor="item-code" required error={errors.code?.message} hint="Service master code, if any">
              <Input id="item-code" className="font-mono" invalid={!!errors.code} {...form.register("code")} />
            </Field>
            <Field label="Name" htmlFor="item-name" required error={errors.name?.message}>
              <Input id="item-name" invalid={!!errors.name} {...form.register("name")} />
            </Field>
            <Field label="Quantity" htmlFor="item-qty" required error={errors.quantity?.message}>
              <Input id="item-qty" className="font-mono" inputMode="numeric" invalid={!!errors.quantity} {...form.register("quantity")} />
            </Field>
            <Field label="Price per unit (₹)" htmlFor="item-price" error={errors.price?.message} hint="Blank: taken from the service master">
              <Input id="item-price" className="font-mono" inputMode="decimal" invalid={!!errors.price} {...form.register("price")} />
            </Field>
            {isImplant && (
              <>
                <Field label="Implant serial" htmlFor="item-serial">
                  <Input id="item-serial" className="font-mono" {...form.register("implantSerial")} />
                </Field>
                <Field label="Implant batch" htmlFor="item-batch">
                  <Input id="item-batch" className="font-mono" {...form.register("implantBatch")} />
                </Field>
              </>
            )}
          </div>
          <div>
            <Button type="submit" variant="secondary" disabled={add.isPending}>
              Add item
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}

// CSSD instrument sets used: only a set CSSD issued that is still sterile can be recorded, so a
// recall of its load can be traced to this patient.
export function SetsCard({ surgery, canRecord }: { surgery: OtSurgery; canRecord: boolean }) {
  const { hospital } = useSessionInfo();
  const open = surgery.status === "SCHEDULED" || surgery.status === "IN_PROGRESS";
  const editable = canRecord && open;
  const issued = useIssuedSets(editable);
  const add = useAddSet(surgery.id);
  const remove = useRemoveSet(surgery.id);
  const [error, setError] = useState<string | null>(null);
  const form = useForm<SurgerySetFormValues>({ resolver: zodResolver(surgerySetSchema), defaultValues: { setId: "" } });
  if (!editable && surgery.sets.length === 0) return null;
  const recorded = new Set(surgery.sets.map((s) => s.setId));
  const choices = (issued.data ?? []).filter((s) => !recorded.has(s.id));

  return (
    <Card title="Instrument sets (CSSD)" description={open ? "Sets issued by CSSD and still sterile. The sterilisation load is kept for recall tracing." : undefined}>
      {error && (
        <Alert tone="warning" title="Not saved">
          {error}
        </Alert>
      )}
      {surgery.sets.length > 0 ? (
        <ul className="flex flex-col divide-y divide-border">
          {surgery.sets.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>
                <span className="font-mono">{s.code}</span> {s.name}
                {s.sterileUntil && (
                  <span className="text-label text-ink-muted">
                    {" "}
                    sterile until <span className="font-mono">{formatDateTime(s.sterileUntil, hospital.timezone)}</span>
                  </span>
                )}
              </span>
              {editable && (
                <Button
                  variant="secondary"
                  disabled={remove.isPending}
                  onClick={() => {
                    setError(null);
                    remove.mutate(s.id, { onSuccess: () => toast("Set removed"), onError: (e) => setError(errorText(e)) });
                  }}
                >
                  Remove set
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-ink-muted">No set recorded yet.</p>
      )}
      {editable && (
        <form
          noValidate
          className="flex flex-wrap items-end gap-3"
          onSubmit={form.handleSubmit((values) => {
            setError(null);
            add.mutate(values.setId, {
              onSuccess: () => {
                toast("Set recorded");
                form.reset({ setId: "" });
              },
              onError: (e) => setError(errorText(e)),
            });
          })}
        >
          <Field label="Set used" htmlFor="surgery-set" required error={form.formState.errors.setId?.message} hint={issued.isSuccess && choices.length === 0 ? "No issued sterile set. Ask CSSD to issue one." : undefined}>
            <Select id="surgery-set" className="min-w-64" invalid={!!form.formState.errors.setId} disabled={!issued.isSuccess} {...form.register("setId")}>
              <option value="">{issued.isPending ? "Finding issued sets" : "Pick from issued sets"}</option>
              {choices.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} {s.name}
                  {s.issuedToName ? ` (${s.issuedToName})` : ""}
                </option>
              ))}
            </Select>
          </Field>
          <Button type="submit" variant="secondary" disabled={add.isPending}>
            Record set
          </Button>
        </form>
      )}
    </Card>
  );
}

function AddendaCard({ surgery, canRecord }: { surgery: OtSurgery; canRecord: boolean }) {
  const { hospital } = useSessionInfo();
  const add = useAddAddendum(surgery.id);
  const [error, setError] = useState<string | null>(null);
  const form = useForm<{ note: string }>({ resolver: zodResolver(addendumSchema), defaultValues: { note: "" } });
  const canAdd = canRecord && surgery.status === "COMPLETED";
  if (!canAdd && surgery.addenda.length === 0) return null;

  return (
    <Card title="Addenda" description="Corrections and later notes. The original notes stay as written.">
      {surgery.addenda.length > 0 && (
        <ul className="flex flex-col gap-3">
          {surgery.addenda.map((a) => (
            <li key={a.id} className="border-l-2 border-border-strong pl-3">
              <p className="whitespace-pre-wrap">{a.note}</p>
              <p className="text-label text-ink-muted">
                {a.authorName ?? "Staff"}, <span className="font-mono">{formatDateTime(a.createdAt, hospital.timezone)}</span>
              </p>
            </li>
          ))}
        </ul>
      )}
      {canAdd && (
        <form
          noValidate
          className="flex flex-col gap-3"
          onSubmit={form.handleSubmit(({ note }) => {
            setError(null);
            add.mutate(note, {
              onSuccess: () => {
                toast("Addendum added");
                form.reset();
              },
              onError: (e) => setError(errorText(e)),
            });
          })}
        >
          {error && (
            <Alert tone="warning" title="Addendum not added">
              {error}
            </Alert>
          )}
          <Field label="New addendum" htmlFor="ot-addendum" error={form.formState.errors.note?.message}>
            <Textarea id="ot-addendum" rows={3} invalid={!!form.formState.errors.note} {...form.register("note")} />
          </Field>
          <div>
            <Button type="submit" variant="secondary" disabled={add.isPending}>
              Add addendum
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}

function CancelDialog({ surgery, onClose }: { surgery: OtSurgery; onClose: () => void }) {
  const status = useSurgeryStatus(surgery.id);
  const [error, setError] = useState<string | null>(null);
  const form = useForm<{ reason: string }>({ resolver: zodResolver(cancelSchema), defaultValues: { reason: "" } });
  return (
    <Dialog
      open
      onClose={onClose}
      title="Cancel this surgery"
      description="The theatre slot is freed. The booking stays on record with the reason."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Keep booking
          </Button>
          <Button type="submit" form="cancel-surgery" variant="danger" disabled={status.isPending}>
            Cancel surgery
          </Button>
        </>
      }
    >
      <form
        id="cancel-surgery"
        noValidate
        className="flex flex-col gap-3"
        onSubmit={form.handleSubmit(({ reason }) => {
          setError(null);
          status.mutate(
            { status: "CANCELLED", reason, version: surgery.version },
            {
              onSuccess: () => {
                toast("Surgery cancelled");
                onClose();
              },
              onError: (e) => setError(errorText(e)),
            },
          );
        })}
      >
        {error && (
          <Alert tone="warning" title="Not cancelled">
            {error}
          </Alert>
        )}
        <Field label="Reason" htmlFor="cancel-reason" required error={form.formState.errors.reason?.message}>
          <Input id="cancel-reason" invalid={!!form.formState.errors.reason} {...form.register("reason")} />
        </Field>
      </form>
    </Dialog>
  );
}

function StatusActions({ surgery }: { surgery: OtSurgery }) {
  const canRecord = usePermission("ot.record");
  const canSchedule = usePermission("ot.schedule");
  const status = useSurgeryStatus(surgery.id);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const move = (next: "IN_PROGRESS" | "COMPLETED", done: string) => {
    setError(null);
    status.mutate({ status: next, version: surgery.version }, { onSuccess: () => toast(done), onError: (e) => setError(errorText(e)) });
  };
  // The API needs sign in and time out (the first two phases) complete before the start.
  const readyToStart = (surgery.checklist[0]?.complete ?? false) && (surgery.checklist[1]?.complete ?? false);
  const allDone = surgery.checklist.every((p) => p.complete);

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap gap-2">
        {canSchedule && surgery.status === "SCHEDULED" && (
          <Button variant="secondary" onClick={() => setCancelling(true)}>
            Cancel surgery
          </Button>
        )}
        {canRecord && surgery.status === "SCHEDULED" && (
          <Button onClick={() => move("IN_PROGRESS", "Surgery started")} disabled={!readyToStart || status.isPending} title={readyToStart ? undefined : "Complete the sign in and time out checklists first"}>
            Start surgery
          </Button>
        )}
        {canRecord && surgery.status === "IN_PROGRESS" && (
          <Button onClick={() => move("COMPLETED", "Surgery completed")} disabled={!allDone || !surgery.notes.procedureDone || status.isPending}>
            <Check size={18} aria-hidden /> Complete surgery
          </Button>
        )}
      </div>
      {error && <p className="text-label text-warning">{error}</p>}
      {cancelling && <CancelDialog surgery={surgery} onClose={() => setCancelling(false)} />}
    </div>
  );
}

export function SurgeryPage({ surgeryId, renderPatient }: { surgeryId: string; renderPatient?: (patientId: string) => ReactNode }) {
  const { hospital } = useSessionInfo();
  const canRecord = usePermission("ot.record");
  const { data: surgery, isPending, error } = useSurgery(surgeryId);

  if (isPending) return <ContentSkeleton />;
  if (error || !surgery)
    return (
      <Alert tone="warning" title="This surgery could not load">
        It may not exist, or you may not have access.{" "}
        <Link href="/ot" className="text-primary hover:underline">
          Back to the schedule
        </Link>
      </Alert>
    );

  const st = SURGERY_STATUS[surgery.status];
  const tz = hospital.timezone;
  return (
    <div className="flex flex-col gap-6">
      {surgery.patient.id && renderPatient?.(surgery.patient.id)}
      <PageHeader
        title={surgery.procedureName}
        description={`Surgery ${surgery.surgeryNumber}`}
        actions={<StatusActions surgery={surgery} />}
      />
      {surgery.status === "CANCELLED" && (
        <Alert tone="info" title="Cancelled">
          {surgery.cancelReason}
        </Alert>
      )}
      <Card title="Booking">
        <DetailList>
          <DetailRow label="Status">
            <StatusPill tone={st.tone}>{st.label}</StatusPill>
            {surgery.priority === "EMERGENCY" && (
              <span className="ml-2">
                <StatusPill tone="warning">{PRIORITY_LABELS.EMERGENCY}</StatusPill>
              </span>
            )}
          </DetailRow>
          <DetailRow label="Theatre">
            <span className="font-mono">{surgery.theatre.code}</span> {surgery.theatre.name}
          </DetailRow>
          <DetailRow label="Planned">
            <span className="font-mono">
              {formatDateTime(surgery.plannedStart, tz)}, {surgery.plannedMinutes} min
            </span>
          </DetailRow>
          <DetailRow label="Surgeon">{surgery.surgeon.name}</DetailRow>
          <DetailRow label="Anaesthetist">{surgery.anaesthetist?.name}</DetailRow>
          <DetailRow label="Anaesthesia">{surgery.anaesthesiaType ? ANAESTHESIA_LABELS[surgery.anaesthesiaType as AnaesthesiaType] ?? surgery.anaesthesiaType : null}</DetailRow>
          {surgery.startedAt && (
            <DetailRow label="Started">
              <span className="font-mono">{formatDateTime(surgery.startedAt, tz)}</span>
            </DetailRow>
          )}
          {surgery.completedAt && (
            <DetailRow label="Completed">
              <span className="font-mono">{formatDateTime(surgery.completedAt, tz)}</span>
            </DetailRow>
          )}
          {surgery.admissionId && (
            <DetailRow label="Admission">
              <Link href={`/ipd/${surgery.admissionId}`} className="text-primary hover:underline">
                Open admission
              </Link>
            </DetailRow>
          )}
        </DetailList>
      </Card>
      <div className="grid gap-6 xl:grid-cols-2">
        <ChecklistCard surgery={surgery} canRecord={canRecord} />
        <NotesCard surgery={surgery} canRecord={canRecord} />
      </div>
      <ItemsCard surgery={surgery} canRecord={canRecord} />
      <SetsCard surgery={surgery} canRecord={canRecord} />
      <AddendaCard surgery={surgery} canRecord={canRecord} />
    </div>
  );
}
