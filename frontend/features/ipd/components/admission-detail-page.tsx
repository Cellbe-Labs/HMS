'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { PatientHeader } from '@/features/patients';
import { BedPicker } from '@/features/beds';
import { ServicePicker } from '@/features/billing';
import { Alert } from '@/shared/components/alert';
import { Button, buttonClass } from '@/shared/components/button';
import { Dialog } from '@/shared/components/dialog';
import { Field, Input, Select } from '@/shared/components/field';
import { PageHeader } from '@/shared/components/page-header';
import { PageSkeleton } from '@/shared/components/skeleton';
import { StatusPill, type Tone } from '@/shared/components/status-pill';
import { Tabs } from '@/shared/components/tabs';
import { usePermission } from '@/shared/hooks/use-permission';
import { formatDateTime, formatDay, todayIn } from '@/shared/lib/format';
import { useSessionInfo } from '@/shared/lib/session-context';
import { toast } from '@/shared/lib/toast';
import {
  useAddNote,
  useAdmission,
  useAdmissionMedications,
  useAdmissionNotes,
  useMarkDoseError,
  useMarkNoteError,
  useOrderMedication,
  useRecordDose,
  useStopMedication,
  useTransferBed,
} from '../hooks/use-ipd';
import type { IpdAdmissionDetail, IpdDoseStatus, IpdNoteKind } from '../types';
import { DischargePanel, type PendingTestsHook } from './discharge-panel';
import { ReasonDialog } from './reason-dialog';
import { StayBillPanel } from './stay-bill-panel';
import { DatePicker } from "@/shared/components/date-picker";
import { useTabParam } from "@/shared/hooks/use-tab-param";

export type StayTab = 'summary' | 'notes' | 'vitals' | 'orders' | 'results' | 'medications' | 'handover' | 'intake' | 'diet' | 'bill' | 'discharge';
type Tab = StayTab;
const STAY_TABS: StayTab[] = ['summary', 'notes', 'vitals', 'orders', 'results', 'medications', 'handover', 'intake', 'diet', 'bill', 'discharge'];

// A ?tab= value from the address, e.g. when an order page sends the doctor back to Results.
export function stayTabFrom(value: string | undefined): StayTab {
  if (value === 'medicines') return 'medications';
  return STAY_TABS.find((t) => t === value) ?? 'summary';
}

const textareaClass = 'w-full rounded-sm border border-border-strong bg-surface px-3 py-2 text-body text-ink';

const NOTE_KINDS: Record<IpdNoteKind, string> = { ROUND: 'Doctor round', PROGRESS: 'Progress note', NURSING: 'Nursing note' };
const DOSE_TONES: Record<IpdDoseStatus, { tone: Tone; label: string }> = {
  GIVEN: { tone: 'success', label: 'Given' },
  HELD: { tone: 'warning', label: 'Held' },
  MISSED: { tone: 'critical', label: 'Missed' },
};

const clock = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone }).format(new Date(iso));

function errorText(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Try again.';
}

function StayStrip({ admission }: { admission: IpdAdmissionDetail }) {
  const { hospital } = useSessionInfo();
  const admitted = admission.status === 'ADMITTED';
  return (
    <dl className="grid gap-3 rounded-md border border-border bg-surface p-4 sm:grid-cols-4">
      <div>
        <dt className="text-label text-ink-muted">Bed</dt>
        <dd>
          <span className="font-mono">{admission.bedCode}</span> <span className="text-ink-muted">{admission.wardName}</span>
        </dd>
      </div>
      <div>
        <dt className="text-label text-ink-muted">Admitted</dt>
        <dd>{formatDateTime(admission.admittedAt, hospital.timezone)}</dd>
      </div>
      <div>
        <dt className="text-label text-ink-muted">Admitting doctor</dt>
        <dd>{admission.admittingDoctorName}</dd>
      </div>
      <div>
        <dt className="text-label text-ink-muted">Status</dt>
        <dd>
          <StatusPill tone={admitted ? 'primary' : 'neutral'}>{admitted ? 'Admitted' : 'Discharged'}</StatusPill>
        </dd>
      </div>
    </dl>
  );
}

function NotesTab({ admission }: { admission: IpdAdmissionDetail }) {
  const { hospital } = useSessionInfo();
  const canWrite = usePermission('ipd.notes.write');
  const { notes } = useAdmissionNotes(admission.id);
  const addNote = useAddNote(admission.id);
  const markError = useMarkNoteError(admission.id);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<IpdNoteKind>('ROUND');
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const editable = admission.status === 'ADMITTED' && canWrite;
  const canCharge = usePermission('billing.bills.create');
  const [service, setService] = useState<{ id: string; name: string } | null>(null);
  const [quantity, setQuantity] = useState('1');
  const chargeable = kind !== 'PROGRESS' && canCharge && admission.status === 'ADMITTED';
  const charging = chargeable && service !== null;

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    setError(null);
    addNote.mutate(
      { kind, note: text.trim(), chargeQuantity: 1, ...(charging ? { chargeServiceId: service.id, chargeQuantity: Math.min(100, Math.max(1, Math.floor(Number(quantity)) || 1)) } : {}) },
      {
        onSuccess: () => {
          toast(charging ? 'Note added. Added to the running bill' : 'Note added');
          setText('');
          setService(null);
          setQuantity('1');
          setOpen(false);
        },
        onError: (e) => setError(errorText(e)),
      },
    );
  };

  const [wrongNoteId, setWrongNoteId] = useState<string | null>(null);
  const closeWrongNote = () => {
    markError.reset();
    setWrongNoteId(null);
  };
  const markInError = (reason: string) => {
    if (!wrongNoteId) return;
    markError.mutate(
      { noteId: wrongNoteId, reason },
      {
        onSuccess: () => {
          toast('Note marked entered in error');
          closeWrongNote();
        },
      },
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-section-title">Rounds and notes</h2>
        {editable && (
          <Button
            onClick={() => {
              setError(null);
              setOpen(true);
            }}
          >
            Add note
          </Button>
        )}
      </div>
      {notes.length === 0 ? (
        <p className="rounded-md border border-dashed border-border p-6 text-center text-ink-muted">No notes yet for this stay.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {notes.map((n) => (
            <li key={n.id} className={`rounded-md border border-border p-4 ${n.isEnteredInError ? 'bg-surface-sunken' : 'bg-surface'}`}>
              <div className="flex flex-wrap items-center justify-between gap-2 text-label text-ink-muted">
                <span>
                  <span className="font-semibold text-ink">{NOTE_KINDS[n.kind as IpdNoteKind] ?? n.kind}</span> · {n.authorName} ·{' '}
                  {formatDateTime(n.createdAt, hospital.timezone)}
                </span>
                {n.isEnteredInError ? (
                  <StatusPill tone="neutral">Entered in error</StatusPill>
                ) : (
                  editable && (
                    <Button variant="ghost" size="sm" onClick={() => setWrongNoteId(n.id)}>
                      Mark entered in error
                    </Button>
                  )
                )}
              </div>
              <p className={`mt-2 whitespace-pre-line ${n.isEnteredInError ? 'text-ink-muted line-through' : ''}`}>{n.note}</p>
              {n.isEnteredInError && <p className="mt-1 text-caption text-ink-muted">Reason: {n.errorReason}</p>}
            </li>
          ))}
        </ul>
      )}

      {wrongNoteId && (
        <ReasonDialog
          id="ipd-note-error"
          title="Mark this note entered in error?"
          description="The note stays on the chart, struck through, with your reason."
          label="Why is the note wrong?"
          confirm="Mark entered in error"
          pending={markError.isPending}
          error={markError.error ? errorText(markError.error) : null}
          onConfirm={markInError}
          onClose={closeWrongNote}
        />
      )}

      <Dialog open={open} onClose={() => setOpen(false)} title="Add note">
        <form onSubmit={save} className="flex flex-col gap-4">
          {error && (
            <Alert tone="critical" title="The note was not saved">
              {error}
            </Alert>
          )}
          <Field label="Kind of note" htmlFor="note-kind">
            <Select id="note-kind" value={kind} onChange={(e) => setKind(e.target.value as IpdNoteKind)}>
              {Object.entries(NOTE_KINDS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          {chargeable && (
            <div className="flex flex-col gap-2 rounded-sm border border-border p-3">
              <p className="text-label text-ink-muted">Charge a service to the bill (optional)</p>
              {service ? (
                <div className="flex flex-wrap items-end gap-3">
                  <p className="text-body">
                    <span className="font-semibold">{service.name}</span> will be added to the running bill.
                  </p>
                  <Field label="Quantity" htmlFor="note-charge-quantity">
                    <Input id="note-charge-quantity" type="number" min={1} max={100} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
                  </Field>
                  <Button variant="secondary" onClick={() => setService(null)}>
                    Remove service
                  </Button>
                </div>
              ) : (
                <ServicePicker onPick={(line) => line.serviceId && setService({ id: line.serviceId, name: line.name })} />
              )}
            </div>
          )}
          <Field label="Note" htmlFor="note-text" required>
            <textarea id="note-text" rows={4} value={text} onChange={(e) => setText(e.target.value)} className={textareaClass} required />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={addNote.isPending}>
              {addNote.isPending ? 'Saving…' : 'Save note'}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

type Suggest = (listId: string, search: string) => ReactNode;

function MedicationsTab({ admission, suggest }: { admission: IpdAdmissionDetail; suggest?: Suggest }) {
  const { hospital } = useSessionInfo();
  const canOrder = usePermission('ipd.medications.order');
  const canGive = usePermission('ipd.medications.give');
  const canRequest = usePermission('pharmacy.indents.create');
  const { medications } = useAdmissionMedications(admission.id);
  const order = useOrderMedication(admission.id);
  const stop = useStopMedication(admission.id);
  const recordDose = useRecordDose(admission.id);
  const markDose = useMarkDoseError(admission.id);
  const [wrongDose, setWrongDose] = useState<{ orderId: string; doseId: string; medicine: string } | null>(null);
  const closeWrongDose = () => {
    markDose.reset();
    setWrongDose(null);
  };
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ medicine: '', dose: '', route: 'Oral', frequency: 'TDS', instructions: '', startDate: '' });
  const admitted = admission.status === 'ADMITTED';

  const save = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    order.mutate(
      {
        medicine: form.medicine.trim(),
        dose: form.dose.trim(),
        route: form.route,
        frequency: form.frequency.trim(),
        instructions: form.instructions.trim() || undefined,
        startDate: form.startDate,
      },
      {
        onSuccess: () => {
          toast('Medicine ordered');
          setForm((f) => ({ ...f, medicine: '', dose: '', instructions: '' }));
          setOpen(false);
        },
        onError: (e) => setError(errorText(e)),
      },
    );
  };

  // A held or missed dose needs its reason (the API refuses it without notes), so those open a dialog.
  const [skipping, setSkipping] = useState<{ id: string; medicine: string; status: 'HELD' | 'MISSED' } | null>(null);
  const chart = (orderId: string, status: IpdDoseStatus, notes?: string) => {
    setError(null);
    recordDose.mutate(
      { orderId, dueTime: new Date().toISOString(), status, notes: notes ?? null },
      {
        onSuccess: () => {
          toast(`Dose recorded: ${DOSE_TONES[status].label.toLowerCase()}`);
          setSkipping(null);
        },
        onError: (e) => {
          if (!notes) setError(errorText(e));
        },
      },
    );
  };
  const closeSkip = () => {
    recordDose.reset();
    setSkipping(null);
  };

  const [stopping, setStopping] = useState<{ id: string; medicine: string } | null>(null);
  const closeStop = () => {
    stop.reset();
    setStopping(null);
  };
  const stopOrder = (reason: string) => {
    if (!stopping) return;
    stop.mutate(
      { orderId: stopping.id, reason },
      {
        onSuccess: () => {
          toast(`${stopping.medicine} stopped`);
          closeStop();
        },
      },
    );
  };

  const field = (key: keyof typeof form) => ({ value: form[key], onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value })) });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-section-title">Medication chart</h2>
        {admitted && canOrder && (
          <Button
            onClick={() => {
              setError(null);
              setForm((f) => ({ ...f, startDate: f.startDate || todayIn(hospital.timezone) }));
              setOpen(true);
            }}
          >
            Order medicine
          </Button>
        )}
      </div>
      {error && !open && (
        <Alert tone="critical" title="The chart was not updated">
          {error}
        </Alert>
      )}
      {medications.length === 0 ? (
        <p className="rounded-md border border-dashed border-border p-6 text-center text-ink-muted">No medicines ordered for this stay.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {medications.map((m) => (
            <li key={m.id} className="rounded-md border border-border bg-surface p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{m.medicine}</p>
                  <p className="text-label text-ink-muted">
                    {m.dose} · {m.route} · {m.frequency} · from {formatDay(m.startDate)}
                  </p>
                  {m.instructions && <p className="text-label text-ink-muted">{m.instructions}</p>}
                </div>
                <div className="flex items-center gap-2">
                  <StatusPill tone={m.isStopped ? 'neutral' : 'success'}>{m.isStopped ? 'Stopped' : 'Active'}</StatusPill>
                  {!m.isStopped && admitted && canOrder && (
                    <Button variant="ghost" size="sm" onClick={() => setStopping({ id: m.id, medicine: m.medicine })}>
                      Stop medicine
                    </Button>
                  )}
                </div>
              </div>
              {m.isStopped && m.stopReason && <p className="mt-1 text-caption text-ink-muted">Stopped: {m.stopReason}</p>}
              {!m.isStopped && admitted && canGive && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" disabled={recordDose.isPending} onClick={() => chart(m.id, 'GIVEN')}>
                    Record given
                  </Button>
                  {canRequest && (
                    <Link href={`/pharmacy/indents/new?admissionId=${admission.id}&medicine=${encodeURIComponent(m.medicine)}`} className={buttonClass('secondary', 'sm')}>
                      Send to pharmacy
                    </Link>
                  )}
                  <Button size="sm" variant="secondary" onClick={() => setSkipping({ id: m.id, medicine: m.medicine, status: 'HELD' })}>
                    Record held
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setSkipping({ id: m.id, medicine: m.medicine, status: 'MISSED' })}>
                    Record missed
                  </Button>
                </div>
              )}
              {(m.doses ?? []).length > 0 && (
                <ul className="mt-3 flex flex-wrap gap-2" aria-label={`Doses of ${m.medicine}`}>
                  {(m.doses ?? []).map((d) => (
                    <li key={d.id} className="flex flex-wrap items-center gap-2 rounded-sm border border-border px-2 py-1 text-label">
                      <span className="font-mono">{clock(d.dueTime, hospital.timezone)}</span>
                      <StatusPill tone={d.isEnteredInError ? 'neutral' : DOSE_TONES[d.status as IpdDoseStatus].tone}>
                        {d.isEnteredInError ? 'Entered in error' : DOSE_TONES[d.status as IpdDoseStatus].label}
                      </StatusPill>
                      {d.givenByName && <span className="text-ink-muted">{d.givenByName}</span>}
                      {d.notes && <span className="text-ink-muted">Reason: {d.notes}</span>}
                      {d.isEnteredInError && d.errorReason && <span className="text-ink-muted">Error: {d.errorReason}</span>}
                      {!d.isEnteredInError && admitted && canGive && (
                        <Button variant="ghost" size="sm" onClick={() => setWrongDose({ orderId: m.id, doseId: d.id, medicine: m.medicine })}>
                          Mark entered in error
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}

      {stopping && (
        <ReasonDialog
          id="ipd-stop-medicine"
          title={`Stop ${stopping.medicine}?`}
          description="No more doses are charted. The order stays on the chart with your reason."
          label="Why is it stopped?"
          confirm="Stop medicine"
          pending={stop.isPending}
          error={stop.error ? errorText(stop.error) : null}
          onConfirm={stopOrder}
          onClose={closeStop}
        />
      )}
      {wrongDose && (
        <ReasonDialog
          id="ipd-dose-error"
          title={`Mark this ${wrongDose.medicine} dose entered in error?`}
          description="The dose stays on the chart, struck out, with your reason. It can then be charted again."
          label="Why is the dose record wrong?"
          confirm="Mark entered in error"
          pending={markDose.isPending}
          error={markDose.error ? errorText(markDose.error) : null}
          onConfirm={(reason) =>
            markDose.mutate(
              { orderId: wrongDose.orderId, doseId: wrongDose.doseId, reason },
              {
                onSuccess: () => {
                  toast('Dose marked entered in error');
                  closeWrongDose();
                },
              },
            )
          }
          onClose={closeWrongDose}
        />
      )}
      {skipping && (
        <ReasonDialog
          id="ipd-skip-dose"
          title={`Record ${skipping.medicine} ${skipping.status === 'HELD' ? 'held' : 'missed'}?`}
          description="The dose is charted as not given, with your reason."
          label={skipping.status === 'HELD' ? 'Why is the dose held?' : 'Why was the dose missed?'}
          confirm={skipping.status === 'HELD' ? 'Record held' : 'Record missed'}
          pending={recordDose.isPending}
          error={recordDose.error ? errorText(recordDose.error) : null}
          onConfirm={(reason) => chart(skipping.id, skipping.status, reason)}
          onClose={closeSkip}
        />
      )}

      <Dialog open={open} onClose={() => setOpen(false)} title="Order medicine">
        <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
          {error && (
            <div className="sm:col-span-2">
              <Alert tone="critical" title="The medicine was not ordered">
                {error}
              </Alert>
            </div>
          )}
          <Field label="Medicine" htmlFor="order-medicine" required className="sm:col-span-2">
            <Input id="order-medicine" required list="order-medicine-list" autoComplete="off" {...field('medicine')} />
            {suggest?.('order-medicine-list', form.medicine)}
          </Field>
          <Field label="Dose" htmlFor="order-dose" required>
            <Input id="order-dose" required placeholder="500 mg" {...field('dose')} />
          </Field>
          <Field label="Route" htmlFor="order-route">
            <Select id="order-route" {...field('route')}>
              {['Oral', 'IV', 'IM', 'SC', 'Inhalation', 'Topical'].map((r) => (
                <option key={r}>{r}</option>
              ))}
            </Select>
          </Field>
          <Field label="Frequency" htmlFor="order-frequency" required hint="OD, BD, TDS, QID, SOS">
            <Input id="order-frequency" required {...field('frequency')} />
          </Field>
          <Field label="Start date" htmlFor="order-start" required>
            <DatePicker id="order-start" required {...field('startDate')} />
          </Field>
          <Field label="Instructions" htmlFor="order-instructions" className="sm:col-span-2">
            <Input id="order-instructions" placeholder="After food" {...field('instructions')} />
          </Field>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={order.isPending}>
              {order.isPending ? 'Ordering…' : 'Order medicine'}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

// Rendered only while open, so the beds are read when the desk asks for them.
function TransferDialog({ admission, onClose }: { admission: IpdAdmissionDetail; onClose: () => void }) {
  const transfer = useTransferBed(admission.id);
  // The new bed is always chosen, never pre-picked: a move to the wrong bed is easy to miss.
  const [bedId, setBedId] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const close = onClose;

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!bedId) return setError('Choose the new bed.');
    setError(null);
    transfer.mutate(
      { toBedId: bedId, notes: notes.trim() || undefined },
      {
        onSuccess: () => {
          toast('Patient moved to the new bed');
          close();
        },
        onError: (e) => setError(errorText(e)),
      },
    );
  };

  return (
    <Dialog open onClose={close} title="Move to another bed">
      <form onSubmit={save} className="flex flex-col gap-4">
        {error && (
          <Alert tone="critical" title="The patient was not moved">
            {error}
          </Alert>
        )}
        <p>
          Now in <span className="font-mono">{admission.bedCode}</span>, {admission.wardName}.
        </p>
        <BedPicker label="New bed" required value={bedId} gender={admission.gender} onChange={setBedId} />
        <Field label="Reason for the move" htmlFor="transfer-notes">
          <Input id="transfer-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" disabled={transfer.isPending || !bedId}>
            {transfer.isPending ? 'Moving…' : 'Move patient'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

// Charts of another module shown inside the stay; the slot is left out when the role cannot open it.
type EmbeddedSlot = (admission: { id: string; patientId: string; status: string }) => ReactNode;

// One stay: the patient name and Back always on top, then one row of tabs.
export function AdmissionDetailPage({ id, initialTab = 'summary', investigations, vitals, orders, usePendingTests, handover, intake, diet, medicineSuggestions }: { id: string; handover?: EmbeddedSlot; intake?: EmbeddedSlot; diet?: EmbeddedSlot; usePendingTests?: PendingTestsHook; initialTab?: StayTab; medicineSuggestions?: Suggest; orders?: (admission: { patientId: string; status: string }) => ReactNode; investigations?: (admission: { patientId: string; status: string }) => ReactNode; vitals?: (admission: { patientId: string; status: string }) => ReactNode }) {
  const [tab, setTab] = useTabParam<Tab>(initialTab, STAY_TABS);
  const [transferOpen, setTransferOpen] = useState(false);
  const canTransfer = usePermission('ipd.transfer');
  const canIndent = usePermission('pharmacy.indents.create');
  const canIcu = usePermission('icu.read');
  const canPantry = usePermission('diet.pantry.order');
  const canOrderMedicine = usePermission('ipd.medications.order');
  // Clinical tabs need clinical rights; reception sees the bed, doctor, status and bill only.
  // The API refuses the same reads.
  const canClinical = usePermission('ipd.clinical.read');
  const canClear = usePermission('ipd.discharge.clear');
  const { admission, loading, error } = useAdmission(id);

  if (loading) return <PageSkeleton variant="patient" />;
  if (error || !admission) {
    return (
      <Alert tone="critical" title="The admission could not load">
        {error ?? 'Go back to Admitted patients and open it again.'}
      </Alert>
    );
  }

  const admitted = admission.status === 'ADMITTED';
  const moreCharts = canIcu && admission.bedType === 'ICU';

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={admission.patientName}
        backHref="/ipd"
        breadcrumb={[{ label: 'Admitted patients', href: '/ipd' }, { label: admission.patientName }]}
      />
      <PatientHeader patientId={admission.patientId} />
      <Tabs
        label="Stay"
        active={tab}
        onChange={setTab}
        tabs={[
          {
            key: 'summary',
            label: 'Summary',
            content: (
              <div className="flex flex-col gap-4">
                <p className="text-ink-muted">
                  Admission <span className="font-mono text-ink">{admission.admissionNumber}</span> · {admission.reason}
                </p>
                <StayStrip admission={admission} />
                {admitted && (canTransfer || canPantry) && (
                  <div className="flex flex-wrap gap-2">
                    {canPantry && (
                      <Link href={`/diet/admissions/${admission.id}/pantry`} className={buttonClass('secondary')}>
                        Order from pantry
                      </Link>
                    )}
                    {canTransfer && (
                      <Button variant="secondary" onClick={() => setTransferOpen(true)}>
                        Move to another bed
                      </Button>
                    )}
                  </div>
                )}
                {moreCharts && (
                  <nav aria-label="Other charts of this stay" className="flex flex-wrap gap-2">
                    {canIcu && admission.bedType === 'ICU' && (
                      <Link href={`/icu/${admission.id}`} className={buttonClass('ghost')}>
                        Open ICU chart
                      </Link>
                    )}
                  </nav>
                )}
              </div>
            ),
          },
          ...(canClinical ? [{ key: 'notes' as const, label: 'Notes', content: <NotesTab admission={admission} /> }] : []),
          ...(canClinical && vitals ? [{ key: 'vitals' as const, label: 'Vitals', content: vitals(admission) }] : []),
          ...(canClinical ? [{
            key: 'orders' as const,
            label: 'Orders',
            content: !admitted ? (
              <p className="rounded-md border border-dashed border-border p-6 text-center text-ink-muted">This stay is discharged, so nothing more can be ordered.</p>
            ) : (
              <div role="group" aria-label="Orders" className="flex flex-wrap items-center gap-2">
                {canOrderMedicine && (
                  <Button variant="secondary" onClick={() => setTab('medications')}>
                    Order medicine
                  </Button>
                )}
                {canIndent && (
                  <Link href={`/pharmacy/indents/new?admissionId=${admission.id}`} className={buttonClass('secondary')}>
                    Order medicines
                  </Link>
                )}
                {orders?.(admission)}
              </div>
            ),
          }] : []),
          ...(canClinical && investigations ? [{ key: 'results' as const, label: 'Results', content: investigations(admission) }] : []),
          ...(canClinical ? [{ key: 'medications' as const, label: 'Medicines', content: <MedicationsTab admission={admission} suggest={medicineSuggestions} /> }] : []),
          ...(handover ? [{ key: 'handover' as const, label: 'Handover', content: handover(admission) }] : []),
          ...(intake ? [{ key: 'intake' as const, label: 'Intake/output', content: intake(admission) }] : []),
          ...(diet ? [{ key: 'diet' as const, label: 'Diet', content: diet(admission) }] : []),
          { key: 'bill', label: 'Bill', content: <StayBillPanel admissionId={admission.id} /> },
          ...(canClinical || canClear
            ? [{ key: 'discharge' as const, label: 'Discharge', content: <DischargePanel admission={admission} usePendingTests={usePendingTests} onJump={(t) => setTab(t === 'investigations' ? (investigations && canClinical ? 'results' : 'bill') : t)} /> }]
            : []),
        ]}
      />
      {transferOpen && <TransferDialog admission={admission} onClose={() => setTransferOpen(false)} />}
    </div>
  );
}
