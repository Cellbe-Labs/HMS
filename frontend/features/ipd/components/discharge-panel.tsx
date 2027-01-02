'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import Link from 'next/link';
import { Alert } from '@/shared/components/alert';
import { ConfirmDialog } from '@/shared/components/confirm-dialog';
import { Button, buttonClass } from '@/shared/components/button';
import { DetailList, DetailRow } from '@/shared/components/detail-list';
import { Field, Input, Select } from '@/shared/components/field';
import { ContentSkeleton } from '@/shared/components/skeleton';
import { usePermission } from '@/shared/hooks/use-permission';
import { ApiError } from '@/shared/lib/api-client';
import { formatDateTime, formatMoney } from '@/shared/lib/format';
import { applyApiErrors } from '@/shared/lib/forms';
import { useSessionInfo } from '@/shared/lib/session-context';
import { DischargeSummaryDraftPanel } from '@/features/ai';
import { BillHeadSummary } from '@/features/billing';
import { toast } from '@/shared/lib/toast';
import {
  useAdmissionBill,
  useDischarge,
  useFinaliseStayBill,
  useAdmissionMedications,
  useSaveDischargeSummary,
} from '../hooks/use-ipd';
import {
  DISCHARGE_DISPOSITIONS,
  dischargeFormSchema,
  dischargeSummaryFormSchema,
  type DischargeFormInput,
  type DischargeFormValues,
  type DischargeSummaryFormInput,
  type DischargeSummaryFormValues,
} from '../schemas/ipd-schemas';
import {
  DISCHARGE_DISPOSITION_LABELS,
  type IpdAdmissionDetail,
  type IpdRunningBillDetail,
} from '../types';
import { DraftBills, OtherUnpaidBills, StayBillTotals } from './stay-bill-panel';
import { AfterDischarge } from './after-discharge';
import { DischargeChecklist, checklistReady, type ChecklistItem } from './discharge-checklist';

export type DischargeJump = 'bill' | 'investigations';
/** Counts the stay's lab and imaging orders not yet resulted; null while unknown or not visible. */
export type PendingTestsHook = (admission: { id: string; patientId: string; admittedAt: string }) => number | null;

function jumpToSummary() {
  const el = document.getElementById('discharge-diagnosis') ?? document.getElementById('discharge-summary-title');
  el?.scrollIntoView({ block: 'center' });
  el?.focus();
}

function LinkButton({ onClick, children }: { onClick: () => void; children: string }) {
  return (
    <button type="button" onClick={onClick} className="text-label font-medium text-primary underline">
      {children}
    </button>
  );
}

const textareaClass =
  'w-full rounded-sm border border-border-strong bg-surface px-3 py-2 text-body text-ink';

type Summary = NonNullable<IpdAdmissionDetail['dischargeSummary']>;

function SummaryForm({ admission, pendingTests }: { admission: IpdAdmissionDetail; pendingTests: number | null }) {
  const save = useSaveDischargeSummary(admission.id);
  const { medications } = useAdmissionMedications(admission.id);
  const running = medications.filter((m) => !m.isStopped);
  const [formError, setFormError] = useState<string | null>(null);
  const signed = admission.dischargeSummary;
  const { roleKeys } = useSessionInfo();
  const isDoctor = roleKeys.includes('doctor');
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    control,
    reset,
    getValues,
    formState: { errors, isDirty },
  } = useForm<DischargeSummaryFormInput, unknown, DischargeSummaryFormValues>({
    resolver: zodResolver(dischargeSummaryFormSchema),
    defaultValues: {
      finalDiagnosis: signed?.finalDiagnosis ?? '',
      treatmentGiven: signed?.treatmentGiven ?? '',
      conditionAtDischarge: signed?.conditionAtDischarge ?? '',
      medicinesAdvice: signed?.medicinesAdvice ?? '',
      followUpAdvice: signed?.followUpAdvice ?? '',
      noMedicinesNeeded: false,
    },
  });
  const [medicines, followUp, noMedicines] = useWatch({
    control,
    name: ['medicinesAdvice', 'followUpAdvice', 'noMedicinesNeeded'],
  });
  const missing = [
    ...(!noMedicines && !medicines?.trim() ? ['medicines to continue'] : []),
    ...(!followUp?.trim() ? ['follow-up advice'] : []),
  ];

  const onSubmit = handleSubmit((values) => {
    setFormError(null);
    save.mutate(values, {
      onSuccess: () => {
        reset(getValues());
        toast('Discharge summary signed');
      },
      onError: (error) =>
        setFormError(
          applyApiErrors(error, setError, [
            'finalDiagnosis',
            'treatmentGiven',
            'conditionAtDischarge',
            'medicinesAdvice',
            'followUpAdvice',
          ]),
        ),
    });
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <DischargeSummaryDraftPanel
        admissionId={admission.id}
        hideWhenOff
        onAccept={(draft) => {
          setValue('finalDiagnosis', draft.finalDiagnosis, { shouldDirty: true });
          setValue('treatmentGiven', draft.treatmentGiven, { shouldDirty: true });
          setValue('conditionAtDischarge', draft.conditionAtDischarge, { shouldDirty: true });
          setValue('medicinesAdvice', draft.medicinesAdvice, { shouldDirty: true });
          setValue('followUpAdvice', draft.followUpAdvice, { shouldDirty: true });
        }}
      />
      {pendingTests ? (
        <Alert tone="warning" title={`${pendingTests} test${pendingTests === 1 ? '' : 's'} not yet resulted`}>
          Signing now leaves {pendingTests === 1 ? 'its result' : 'their results'} out of the summary. Check Results first.
        </Alert>
      ) : null}
      {formError && (
        <Alert tone="critical" title="The summary was not saved">
          {formError}
        </Alert>
      )}
      <Field
        label="Final diagnosis"
        htmlFor="discharge-diagnosis"
        required
        error={errors.finalDiagnosis?.message}
      >
        <Input
          id="discharge-diagnosis"
          invalid={Boolean(errors.finalDiagnosis)}
          {...register('finalDiagnosis')}
        />
      </Field>
      <Field
        label="Treatment given"
        htmlFor="discharge-treatment"
        required
        error={errors.treatmentGiven?.message}
      >
        <textarea
          id="discharge-treatment"
          rows={3}
          className={textareaClass}
          aria-invalid={Boolean(errors.treatmentGiven) || undefined}
          {...register('treatmentGiven')}
        />
      </Field>
      <Field
        label="Condition at discharge"
        htmlFor="discharge-condition"
        required
        error={errors.conditionAtDischarge?.message}
      >
        <Input
          id="discharge-condition"
          invalid={Boolean(errors.conditionAtDischarge)}
          {...register('conditionAtDischarge')}
        />
      </Field>
      <Field
        label="Medicines to continue"
        htmlFor="discharge-medicines"
        required
        error={errors.medicinesAdvice?.message}
      >
        {running.length > 0 && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-caption text-ink-muted">{running.length} medicine{running.length === 1 ? '' : 's'} still running on this stay.</span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() =>
                setValue(
                  'medicinesAdvice',
                  running.map((m) => `${m.medicine} ${m.dose}, ${m.route}, ${m.frequency}${m.instructions ? ` (${m.instructions})` : ''}`).join('\n'),
                  { shouldDirty: true },
                )
              }
            >
              Fill from this stay
            </Button>
          </div>
        )}
        <textarea
          id="discharge-medicines"
          rows={2}
          className={textareaClass}
          disabled={Boolean(noMedicines)}
          {...register('medicinesAdvice')}
        />
        <label className="flex items-center gap-2 text-caption text-ink-muted">
          <input type="checkbox" {...register('noMedicinesNeeded')} />
          No medicines needed at discharge
        </label>
      </Field>
      <Field
        label="Follow-up advice"
        htmlFor="discharge-followup"
        required
        error={errors.followUpAdvice?.message}
      >
        <Input id="discharge-followup" placeholder="For example: review in OPD after 7 days" {...register('followUpAdvice')} />
      </Field>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SignedBy summary={signed} />
        <p className="text-caption text-ink-muted">{isDoctor ? 'Only the treating doctor can sign.' : 'Only a doctor can sign. Ask the treating doctor to sign in and sign it.'}</p>
        {missing.length > 0 && (
          <p className="text-caption text-ink-muted">Fill in {missing.join(' and ')} to sign.</p>
        )}
        <Button type="submit" disabled={save.isPending || !isDoctor || missing.length > 0 || Boolean(signed && !isDirty)}>
          {save.isPending ? 'Signing…' : !signed ? 'Sign summary' : isDirty ? 'Sign the changed summary' : 'Summary signed'}
        </Button>
      </div>
    </form>
  );
}

function SignedBy({ summary }: { summary: Summary | undefined }) {
  const { hospital } = useSessionInfo();
  if (!summary) return <p className="text-caption text-ink-muted">Not signed yet.</p>;
  return (
    <p className="text-caption text-ink-muted">
      Signed by {summary.signedByName} on {formatDateTime(summary.signedAt, hospital.timezone)}
    </p>
  );
}

function SummaryView({ summary }: { summary: Summary }) {
  return (
    <div className="flex flex-col gap-2">
      <DetailList>
        <DetailRow label="Final diagnosis">{summary.finalDiagnosis}</DetailRow>
        <DetailRow label="Treatment given">
          <span className="whitespace-pre-line">{summary.treatmentGiven}</span>
        </DetailRow>
        <DetailRow label="Condition at discharge">{summary.conditionAtDischarge}</DetailRow>
        <DetailRow label="Medicines to continue">
          {summary.medicinesAdvice && (
            <span className="whitespace-pre-line">{summary.medicinesAdvice}</span>
          )}
        </DetailRow>
        <DetailRow label="Follow-up advice">{summary.followUpAdvice}</DetailRow>
      </DetailList>
      <SignedBy summary={summary} />
    </div>
  );
}

// UNPAID_BALANCE carries the balance the API found; it can be more than the screen showed.
function unpaidFrom(error: unknown): number | null {
  if (!(error instanceof ApiError) || error.code !== 'UNPAID_BALANCE') return null;
  const due = (error.details as { dueMinor?: unknown } | null)?.dueMinor;
  return typeof due === 'number' ? due : null;
}

function Clearance({
  admission,
  bill,
  pendingTests,
  onJump,
}: {
  admission: IpdAdmissionDetail;
  bill: IpdRunningBillDetail;
  pendingTests: number | null;
  onJump?: (tab: DischargeJump) => void;
}) {
  const { hospital } = useSessionInfo();
  const finalise = useFinaliseStayBill(admission.id);
  const discharge = useDischarge(admission.id);
  const canSeeBill = usePermission('billing.read');
  const [formError, setFormError] = useState<string | null>(null);
  const [serverDue, setServerDue] = useState<number | null>(null);
  // The API's figure from a refused discharge can be more than the screen showed. It is kept only
  // until the bill is read again, so a balance paid at billing stops showing as unpaid.
  const [serverDueFor, setServerDueFor] = useState<number | null>(null);
  const balanceDue = Math.max(bill.balanceDueMinor, serverDueFor === bill.balanceDueMinor ? (serverDue ?? 0) : 0);
  const signed = admission.summaryCheck?.signed ?? Boolean(admission.dischargeSummary);
  const billFinal = bill.billStatus === 'FINAL';
  const {
    register,
    control,
    handleSubmit,
    setError,
    setValue,
    formState: { errors },
  } = useForm<DischargeFormInput, unknown, DischargeFormValues>({
    resolver: zodResolver(dischargeFormSchema),
    defaultValues: {
      balanceDueMinor: 0,
      unpaidReason: '',
      disposition: 'NORMAL',
      referralTo: '',
      dispositionNote: '',
    },
  });
  const watchedDisposition = useWatch({ control, name: 'disposition' });
  const summary = admission.dischargeSummary;
  const hasMedicines = admission.summaryCheck?.hasMedicines ?? Boolean(summary?.medicinesAdvice?.trim());
  const hasFollowUp = admission.summaryCheck?.hasFollowUp ?? Boolean(summary?.followUpAdvice?.trim());
  const unpaidReason = useWatch({ control, name: 'unpaidReason' });
  const testsDone = pendingTests === null || pendingTests === 0;
  const draftCount = bill.draftBills.length;
  const items: ChecklistItem[] = [
    {
      key: 'summary',
      label: 'Discharge summary written and signed',
      done: signed,
      status: signed ? 'Signed' : 'Not signed',
      action: <LinkButton onClick={jumpToSummary}>Write the summary</LinkButton>,
    },
    {
      key: 'medicines',
      label: 'Discharge medicines',
      done: hasMedicines,
      status: hasMedicines ? 'Done' : 'Missing',
      action: <LinkButton onClick={jumpToSummary}>Fill in the summary</LinkButton>,
    },
    {
      key: 'followup',
      label: 'Follow-up advice',
      done: hasFollowUp,
      status: hasFollowUp ? 'Done' : 'Missing',
      action: <LinkButton onClick={jumpToSummary}>Fill in the summary</LinkButton>,
    },
    {
      key: 'tests',
      label: 'Lab and imaging results',
      done: testsDone,
      // Null: this role cannot see the orders (or they are still loading), so nothing is claimed.
      status: pendingTests === null ? 'Not checked here' : testsDone ? 'All resulted' : `${pendingTests} pending`,
      action: onJump && <LinkButton onClick={() => onJump('investigations')}>Open results</LinkButton>,
    },
    {
      key: 'balance',
      label: 'Balance paid, or cleared with a reason',
      done: balanceDue === 0 || Boolean(unpaidReason?.trim()),
      status:
        balanceDue === 0
          ? billFinal
            ? 'Paid in full'
            : 'Covered by the deposit'
          : unpaidReason?.trim()
            ? 'Cleared with a reason'
            : `${formatMoney(balanceDue, hospital.currency)} unpaid`,
      action: (
        <>
          {onJump && <LinkButton onClick={() => onJump('bill')}>Open the bill</LinkButton>}
          {canSeeBill &&
            bill.otherUnpaidBills.map((b) => (
              <Link key={b.id} href={`/billing/${b.id}`} className="text-label font-medium text-primary underline">
                Pay {b.billNumber}
              </Link>
            ))}
        </>
      ),
    },
    {
      key: 'drafts',
      label: 'Draft bills finalised or cancelled',
      done: draftCount === 0,
      status: draftCount === 0 ? 'None open' : `${draftCount} open`,
      action: (
        <>
          {canSeeBill &&
            bill.draftBills.map((b) => (
              <Link key={b.id} href={`/billing/${b.id}`} className="text-label font-medium text-primary underline">
                Open draft {formatMoney(b.totalMinor, hospital.currency)}
              </Link>
            ))}
        </>
      ),
    },
  ];
  const ready = checklistReady(items);

  const [confirmingBill, setConfirmingBill] = useState(false);
  const makeFinalBill = () => {
    setConfirmingBill(false);
    setFormError(null);
    finalise.mutate(admission.version, {
      onSuccess: ({ data }) => toast(`Final bill ${data.billNumber} made`),
      onError: (error) => setFormError(error.message),
    });
  };

  const submit = handleSubmit((values) => {
    setFormError(null);
    discharge.mutate(
      {
        version: admission.version,
        unpaidReason: values.unpaidReason,
        disposition: values.disposition,
        referralTo: values.referralTo,
        dispositionNote: values.dispositionNote,
      },
      {
        onSuccess: () => toast('Patient discharged. The bed is now being cleaned.'),
        onError: (error) => {
          const due = unpaidFrom(error);
          if (due !== null) {
            setServerDue(due);
            setServerDueFor(bill.balanceDueMinor);
          }
          setFormError(
            applyApiErrors(error, setError, ['unpaidReason', 'referralTo', 'dispositionNote']),
          );
        },
      },
    );
  });
  const onDischarge = (event: React.FormEvent<HTMLFormElement>) => {
    setValue('balanceDueMinor', balanceDue);
    return submit(event);
  };

  return (
    <form onSubmit={onDischarge} noValidate className="flex flex-col gap-4">
      <DischargeChecklist items={items} />

      <StayBillTotals bill={bill} />

      <OtherUnpaidBills bill={bill} />

      <DraftBills bill={bill} />

      <StayHeadSummary bill={bill} />

      {formError && (
        <Alert tone="critical" title="The patient was not discharged">
          {formError}
        </Alert>
      )}

      {!signed && (
        <Alert tone="info" title="Sign the discharge summary first">
          The doctor signs the summary before the final bill is made.
        </Alert>
      )}

      {balanceDue > 0 && (
        <>
          <Alert
            tone="critical"
            title={`${formatMoney(balanceDue, hospital.currency)} is still unpaid`}
          >
            Take the payment at billing, or record why the patient is cleared anyway. The reason is
            kept in the audit log.
            {canSeeBill && bill.billId && (
              <>
                {' '}
                <Link
                  href={`/billing/${bill.billId}`}
                  className="font-medium text-primary underline"
                >
                  Open the bill
                </Link>
              </>
            )}
          </Alert>
          <Field
            label="Reason to clear with a balance unpaid"
            htmlFor="discharge-unpaid-reason"
            required
            error={errors.unpaidReason?.message}
          >
            <textarea
              id="discharge-unpaid-reason"
              rows={2}
              className={textareaClass}
              aria-invalid={Boolean(errors.unpaidReason) || undefined}
              {...register('unpaidReason')}
            />
          </Field>
        </>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Discharge disposition" htmlFor="discharge-disposition">
          <Select id="discharge-disposition" {...register('disposition')}>
            {DISCHARGE_DISPOSITIONS.map((d) => (
              <option key={d} value={d}>
                {DISCHARGE_DISPOSITION_LABELS[d]}
              </option>
            ))}
          </Select>
        </Field>
        {watchedDisposition === 'REFERRED_OUT' && (
          <Field
            label="Referred to facility / hospital"
            htmlFor="discharge-referral-to"
            required
            error={errors.referralTo?.message}
          >
            <Input
              id="discharge-referral-to"
              placeholder="e.g. City Apex Medical Centre"
              invalid={Boolean(errors.referralTo)}
              {...register('referralTo')}
            />
          </Field>
        )}
      </div>
      <Field
        label="Disposition note (optional)"
        htmlFor="discharge-disposition-note"
        error={errors.dispositionNote?.message}
      >
        <Input
          id="discharge-disposition-note"
          placeholder="e.g. Discharged with ambulance support / family request…"
          {...register('dispositionNote')}
        />
      </Field>

      <div className="flex flex-wrap justify-end gap-2">
        {!billFinal && (
          <Button
            variant="secondary"
            onClick={() => setConfirmingBill(true)}
            disabled={!signed || finalise.isPending}
          >
            {finalise.isPending ? 'Making bill…' : 'Make final bill'}
          </Button>
        )}
        <ConfirmDialog open={confirmingBill} onClose={() => setConfirmingBill(false)} title="Make the final bill?" confirmLabel="Make final bill" onConfirm={makeFinalBill}>
          Room charges up to now are added, the deposit is used, and the bill can no longer be edited.
        </ConfirmDialog>
        <Button type="submit" disabled={!ready || discharge.isPending}>
          {discharge.isPending ? 'Discharging…' : 'Discharge patient'}
        </Button>
      </div>
    </form>
  );
}

function Discharged({
  admission,
  depositHeldMinor,
}: {
  admission: IpdAdmissionDetail;
  depositHeldMinor: number;
}) {
  const { hospital } = useSessionInfo();
  const dispositionLabel = admission.dischargeDisposition
    ? DISCHARGE_DISPOSITION_LABELS[admission.dischargeDisposition]
    : DISCHARGE_DISPOSITION_LABELS.NORMAL;
  return (
    <>
      <Alert
        tone={admission.dischargeReason ? 'warning' : 'success'}
        title={`Discharged on ${formatDateTime(admission.dischargedAt, hospital.timezone)}`}
      >
        <p>
          {admission.dischargeReason
            ? `Cleared with a balance unpaid: ${admission.dischargeReason}`
            : 'The bill was paid in full.'}
        </p>
        <p className="mt-1 text-caption">
          Disposition: <strong>{dispositionLabel}</strong>
          {admission.referralTo ? ` · Referred to: ${admission.referralTo}` : ''}
          {admission.dispositionNote ? ` — ${admission.dispositionNote}` : ''}
        </p>
      </Alert>
      <AfterDischarge admission={admission} />
      {/* Money the hospital still holds for someone who has left: easy to forget at the desk. */}
      {depositHeldMinor > 0 && (
        <Alert
          tone="warning"
          title={`${formatMoney(depositHeldMinor, hospital.currency)} of the deposit is still held`}
        >
          Refund it to the patient from the Bills and payments tab of{' '}
          <Link
            href={`/patients/${admission.patientId}`}
            className="font-medium text-primary underline"
          >
            their record
          </Link>
          .
        </Alert>
      )}
    </>
  );
}

// The Discharge tab, in the order the hospital follows: signed summary, final bill, deposit
// applied, clearance. Clearing releases the bed to cleaning.
// The stay by bill head (room, doctor, medicines ...) and who pays what, from billing.
function StayHeadSummary({ bill }: { bill: IpdRunningBillDetail }) {
  return (
    <section aria-labelledby="stay-heads-title" className="flex flex-col gap-2">
      <h3 id="stay-heads-title" className="text-label font-semibold">
        Summary by head
      </h3>
      <BillHeadSummary
        heads={bill.heads}
        payable={bill.payable}
        final={bill.billStatus === 'FINAL'}
      />
    </section>
  );
}

const noPendingTests: PendingTestsHook = () => null;

export function DischargePanel({
  admission,
  usePendingTests = noPendingTests,
  onJump,
}: {
  admission: IpdAdmissionDetail;
  usePendingTests?: PendingTestsHook;
  onJump?: (tab: DischargeJump) => void;
}) {
  const pendingTests = usePendingTests(admission);
  const canSign = usePermission('ipd.discharge.summary');
  const canClear = usePermission('ipd.discharge.clear');
  const canClinical = usePermission('ipd.clinical.read');
  const { bill, loading } = useAdmissionBill(admission.id);
  const admitted = admission.status === 'ADMITTED';

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {canClinical && (
      <section
        className="flex flex-col gap-3 rounded-md border border-border bg-surface p-4"
        aria-labelledby="discharge-summary-title"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="discharge-summary-title" className="text-section-title">
            Discharge summary
          </h2>
          {admission.dischargeSummary && (
            <Link
              href={`/ipd/${admission.id}/summary/print`}
              className={buttonClass('secondary', 'sm')}
            >
              Print summary
            </Link>
          )}
        </div>
        {admitted && canSign ? (
          <SummaryForm admission={admission} pendingTests={pendingTests} />
        ) : admission.dischargeSummary ? (
          <SummaryView summary={admission.dischargeSummary} />
        ) : (
          <p className="text-ink-muted">Not signed yet. A doctor signs the summary.</p>
        )}
      </section>
      )}

      <section
        className="flex flex-col gap-3 rounded-md border border-border bg-surface p-4"
        aria-labelledby="discharge-clearance-title"
      >
        <h2 id="discharge-clearance-title" className="text-section-title">
          Bill and clearance
        </h2>
        {!admitted ? (
          <Discharged admission={admission} depositHeldMinor={bill?.depositBalanceMinor ?? 0} />
        ) : loading || !bill ? (
          <ContentSkeleton />
        ) : canClear ? (
          <Clearance admission={admission} bill={bill} pendingTests={pendingTests} onJump={onJump} />
        ) : (
          <>
            <StayBillTotals bill={bill} />
            <OtherUnpaidBills bill={bill} />
            <StayHeadSummary bill={bill} />
            <p className="text-caption text-ink-muted">
              Billing or the ward in-charge makes the final bill and clears the patient.
            </p>
          </>
        )}
      </section>
    </div>
  );
}
