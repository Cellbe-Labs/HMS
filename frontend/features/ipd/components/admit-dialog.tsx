'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Check } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useState, type ReactNode } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { BedPicker, type BedPickerStage } from '@/features/beds';
import { useEmergencyCases } from '@/features/emergency';
import { PatientPicker, usePatient, type PickedPatient } from '@/features/patients';
import { DoctorPicker } from '@/features/staff';
import { Alert } from '@/shared/components/alert';
import { Button } from '@/shared/components/button';
import { DateTimePicker } from '@/shared/components/date-picker';
import { Dialog } from '@/shared/components/dialog';
import { PageHeader } from '@/shared/components/page-header';
import { Field, Input, Select, Textarea } from '@/shared/components/field';
import { applyApiErrors } from '@/shared/lib/forms';
import { toast } from '@/shared/lib/toast';
import { useAdmit } from '../hooks/use-ipd';
import { DEPOSIT_MODES, admitFormSchema, type AdmitFormInput, type AdmitFormValues } from '../schemas/ipd-schemas';

interface AdmitDialogProps {
  open: boolean;
  onClose: () => void;
  onAdmitted: (admission: { id: string }) => void;
  initialPatientId?: string;
  initialDoctorId?: string;
  initialVisitId?: string;
  // A free bed chosen on the bed board: the bed steps open on it.
  initialBedId?: string;
  // Show as a full page (two columns and a Save bar) instead of a dialog.
  asPage?: boolean;
}

const SOURCES: Record<AdmitFormInput['source'], string> = {
  DIRECT: 'Direct, at the desk',
  OPD: 'From an OPD visit',
  EMERGENCY: 'From emergency',
  TRANSFER: 'Transfer from another hospital',
};

const MODE_LABELS: Record<(typeof DEPOSIT_MODES)[number], string> = { CASH: 'Cash', CARD: 'Card', UPI: 'UPI', BANK_TRANSFER: 'Bank transfer' };

// "YYYY-MM-DDTHH:mm" in the browser's clock, for the date-time field (staff are in the hospital).
function localNow() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

const STEPS = ['Patient', 'Floor', 'Room', 'Bed', 'Details'] as const;

// The admission steps in order; done steps get a tick, the current one is highlighted.
function StepList({ current }: { current: number }) {
  return (
    <ol aria-label="Admission steps" className="flex flex-wrap gap-x-4 gap-y-2 text-label">
      {STEPS.map((s, i) => {
        const done = i < current;
        const now = i === current;
        return (
          <li key={s} aria-current={now ? 'step' : undefined} className={`flex items-center gap-1.5 ${now ? 'font-medium text-ink' : 'text-ink-muted'}`}>
            <span
              aria-hidden
              className={`grid size-6 place-items-center rounded-pill border font-mono text-caption ${
                done ? 'border-primary bg-primary text-on-primary' : now ? 'border-primary text-primary' : 'border-border'
              }`}
            >
              {done ? <Check size={14} /> : i + 1}
            </span>
            {s}
            {done && <span className="sr-only">(done)</span>}
          </li>
        );
      })}
    </ol>
  );
}

function Section({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-3 rounded-md border border-border p-4">
      <h3 className="text-label font-semibold text-ink">
        <span className="font-mono text-ink-muted">{n}.</span> {title}
      </h3>
      {children}
    </section>
  );
}

// The patient's open emergency cases, for an admission that comes from Emergency.
function EmergencyCaseField({ patientMrn, patientId, value, onChange, error }: { patientMrn: string; patientId: string; value: string; onChange: (id: string) => void; error?: string }) {
  const cases = useEmergencyCases({ page: 1, pageSize: 25, status: 'OPEN', search: patientMrn });
  const open = (cases.data?.data ?? []).filter((c) => c.patientId === patientId);
  const none = cases.data && open.length === 0;
  return (
    <Field
      label="Emergency case"
      htmlFor="admit-er-case"
      required
      error={error ?? (cases.error ? `Cases could not load. ${cases.error.message}` : undefined)}
      hint={none ? 'This patient has no open emergency case.' : 'The case closes when the patient is admitted.'}
    >
      <Select id="admit-er-case" invalid={!!error} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose the case</option>
        {open.map((c) => (
          <option key={c.id} value={c.id}>
            {c.caseNumber}: {c.chiefComplaint}
          </option>
        ))}
      </Select>
    </Field>
  );
}

// Rendered only while open, so doctors and beds are read when the desk asks for them.
function AdmitForm({ onClose, onAdmitted, initialPatientId = '', initialDoctorId = '', initialVisitId, initialBedId = '', asPage = false }: Omit<AdmitDialogProps, 'open'>) {
  const admit = useAdmit();
  // Any active doctor can be chosen; the server stores their login when they have one.
  const [picked, setPicked] = useState<PickedPatient | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [caseId, setCaseId] = useState('');
  const [caseError, setCaseError] = useState<string>();
  const [bedStage, setBedStage] = useState<BedPickerStage>('floor');
  const [nowMax] = useState(localNow);
  const {
    register,
    handleSubmit,
    control,
    setValue,
    setError,
    formState: { errors },
  } = useForm<AdmitFormInput, unknown, AdmitFormValues>({
    resolver: zodResolver(admitFormSchema),
    defaultValues: {
      patientId: initialPatientId,
      admittingDoctorId: initialDoctorId,
      bedId: initialBedId,
      reason: '',
      admittedAt: nowMax,
      source: initialVisitId ? 'OPD' : 'DIRECT',
      deposit: '',
      depositMode: 'CASH',
    },
  });
  const [patientId, deposit, bedId, source] = useWatch({ control, name: ['patientId', 'deposit', 'bedId', 'source'] });
  const patient = usePatient(patientId);
  const choosePatient = (p: PickedPatient | null) => {
    setPicked(p);
    setCaseId('');
    setValue('patientId', p?.id ?? '', { shouldValidate: p !== null });
  };
  const chooseBed = useCallback((id: string) => setValue('bedId', id, { shouldValidate: id !== '' }), [setValue]);

  const current = !patientId ? 0 : bedId ? 4 : bedStage === 'floor' ? 1 : bedStage === 'room' ? 2 : 3;

  const onSubmit = handleSubmit((values) => {
    setFormError(null);
    setCaseError(undefined);
    const fromEmergency = values.source === 'EMERGENCY';
    if (fromEmergency && !caseId) return setCaseError('Choose the emergency case');
    admit.mutate(
      { ...values, sourceVisitId: fromEmergency ? caseId : (initialVisitId ?? null) },
      {
        onSuccess: (res) => {
          toast(`Admitted to bed ${res.data.bedCode}, admission ${res.data.admissionNumber}`);
          onAdmitted(res.data);
          if (!asPage) onClose();
        },
        onError: (error) =>
          setFormError(applyApiErrors(error, setError, ['patientId', 'admittingDoctorId', 'bedId', 'reason', 'admittedAt', 'source', 'depositMode'])),
      },
    );
  });

  const patientName = picked?.fullName ?? patient.data?.fullName;
  const patientMrn = picked?.mrn ?? patient.data?.mrn;

  const errorAlert = formError && (
    <Alert tone="critical" title="Not admitted">
      {formError}
    </Alert>
  );
  const patientAndBed = (
    <>
        {/* Outside the form, so Enter in the search box does not submit the admission. */}
        <Section n={1} title="Registered patient">
          {patientId ? (
            <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-surface-sunken p-3">
              <p>
                {patientName ? (
                  <>
                    <span className="font-medium">{patientName}</span> <span className="font-mono text-label text-ink-muted">{patientMrn}</span>
                  </>
                ) : (
                  'Patient chosen'
                )}
              </p>
              {!initialPatientId && (
                <Button variant="ghost" size="sm" onClick={() => choosePatient(null)}>
                  Change patient
                </Button>
              )}
            </div>
          ) : (
            <div>
              <PatientPicker title="Who is being admitted?" onPick={choosePatient} />
              {errors.patientId && <p className="mt-1 text-caption text-critical">{errors.patientId.message}</p>}
            </div>
          )}
        </Section>

        <Section n={2} title="Floor, room and bed">
          <BedPicker
            label="Bed"
            required
            value={bedId}
            gender={patient.data?.gender}
            error={errors.bedId?.message}
            onChange={chooseBed}
            onStageChange={setBedStage}
          />
        </Section>

    </>
  );
  const details = (
    <>
        <form id="ipd-admit" onSubmit={onSubmit} noValidate>
          <Section n={3} title="Admission details">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Admitted on" htmlFor="admit-at" required error={errors.admittedAt?.message} hint="When the patient came in. Not in the future.">
                <DateTimePicker id="admit-at" max={nowMax} invalid={!!errors.admittedAt} {...register('admittedAt')} />
              </Field>
              <Field
                label="Admitting doctor"
                htmlFor="admit-doctor"
                required
                error={errors.admittingDoctorId?.message}
                hint="Any active doctor."
              >
                <Controller
                  control={control}
                  name="admittingDoctorId"
                  render={({ field }) => <DoctorPicker id="admit-doctor" invalid={!!errors.admittingDoctorId} {...field} />}
                />
              </Field>
              <Field
                label="Reason for admission"
                htmlFor="admit-reason"
                required
                error={errors.reason?.message}
                hint="Provisional diagnosis or complaint, for example Community-acquired pneumonia."
                className="sm:col-span-2"
              >
                <Textarea id="admit-reason" rows={2} invalid={!!errors.reason} {...register('reason')} />
              </Field>
              <Field label="Comes from" htmlFor="admit-source" error={errors.source?.message}>
                <Select id="admit-source" {...register('source')}>
                  {Object.entries(SOURCES).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
              </Field>
              {source === 'EMERGENCY' && patientId && patientMrn && (
                <EmergencyCaseField patientId={patientId} patientMrn={patientMrn} value={caseId} onChange={setCaseId} error={caseError} />
              )}
              <Field label="Advance deposit, ₹ (optional)" htmlFor="admit-deposit" error={errors.deposit?.message}>
                <Input id="admit-deposit" inputMode="decimal" invalid={!!errors.deposit} {...register('deposit')} />
              </Field>
              {deposit.trim() !== '' && (
                <Field label="Deposit paid by" htmlFor="admit-mode" error={errors.depositMode?.message}>
                  <Select id="admit-mode" {...register('depositMode')}>
                    {DEPOSIT_MODES.map((m) => (
                      <option key={m} value={m}>
                        {MODE_LABELS[m]}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
            </div>
          </Section>
        </form>
    </>
  );

  if (asPage) {
    return (
      <div className="space-y-6">
        <PageHeader title="Admit patient" description="Patient, then floor, room and bed, then the admission details. Takes the bed and opens the running bill." />
        <StepList current={current} />
        {errorAlert}
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
          <div className="flex flex-col gap-4">{patientAndBed}</div>
          <div className="flex flex-col gap-4">{details}</div>
        </div>
        <div className="sticky bottom-0 flex items-center justify-end gap-3 border-t border-border bg-surface px-1 py-3">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="ipd-admit" disabled={admit.isPending}>
            {admit.isPending ? 'Admitting…' : 'Admit patient'}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="Admit patient"
      description="Patient, then floor, room and bed, then the admission details. Takes the bed and opens the running bill."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="ipd-admit" disabled={admit.isPending}>
            {admit.isPending ? 'Admitting…' : 'Admit patient'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <StepList current={current} />
        {errorAlert}
        {patientAndBed}
        {details}
      </div>
    </Dialog>
  );
}

export function AdmitDialog({ open, ...props }: AdmitDialogProps) {
  return open ? <AdmitForm {...props} /> : null;
}

// The admission on a page of its own, opened from the inpatients list, the patient record and the bed board.
export function AdmitPage({ initialPatientId, initialBedId, initialVisitId, initialDoctorId, returnTo = '/ipd' }: Pick<AdmitDialogProps, 'initialPatientId' | 'initialBedId' | 'initialVisitId' | 'initialDoctorId'> & { returnTo?: string }) {
  const router = useRouter();
  return <AdmitForm asPage initialPatientId={initialPatientId} initialBedId={initialBedId} initialVisitId={initialVisitId} initialDoctorId={initialDoctorId} onClose={() => router.push(returnTo)} onAdmitted={(a) => router.push(`/ipd/${a.id}`)} />;
}
