'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Wallet } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { billSourceLabel, PatientReceipts, PaymentDialog, ServicePicker, type PaymentTarget } from '@/features/billing';
import { toast } from '@/shared/lib/toast';
import { Alert } from '@/shared/components/alert';
import { Button } from '@/shared/components/button';
import { usePermission } from '@/shared/hooks/use-permission';
import { ContentSkeleton } from '@/shared/components/skeleton';
import { StatusPill } from '@/shared/components/status-pill';
import { formatDay, formatMoney } from '@/shared/lib/format';
import { useSessionInfo } from '@/shared/lib/session-context';
import { ipdKeys, useAddStayCharge, useAdmissionBill } from '../hooks/use-ipd';
import type { IpdRunningBillDetail } from '../types';

const cell = 'px-3 py-2';
const num = `${cell} text-right font-mono`;

const STATUS_WORDS: Record<IpdRunningBillDetail['billStatus'], { tone: 'warning' | 'success' | 'neutral'; label: string }> = {
  NONE: { tone: 'neutral', label: 'No bill yet' },
  DRAFT: { tone: 'warning', label: 'Running, not final' },
  FINAL: { tone: 'success', label: 'Final' },
  CANCELLED: { tone: 'neutral', label: 'Cancelled' },
};

// The money lines that decide clearance: total, deposit, paid and what is still due.
export function StayBillTotals({ bill }: { bill: IpdRunningBillDetail }) {
  const { hospital } = useSessionInfo();
  const money = (minor: number) => formatMoney(minor, hospital.currency);
  const final = bill.billStatus === 'FINAL';
  return (
    <dl className="grid gap-1 text-body">
      <div className="flex justify-between gap-4">
        <dt className="text-ink-muted">{final ? 'Stay bill total' : 'Stay bill so far'}</dt>
        <dd className="font-mono">{money(bill.estimatedTotalMinor)}</dd>
      </div>
      <div className="flex justify-between gap-4">
        <dt className="text-ink-muted">{final ? 'Deposit used' : 'Deposit to be used'}</dt>
        <dd className="font-mono">{money(bill.depositAppliedMinor)}</dd>
      </div>
      {final && (
        <div className="flex justify-between gap-4">
          <dt className="text-ink-muted">Paid, including deposit</dt>
          <dd className="font-mono">{money(bill.paidMinor)}</dd>
        </div>
      )}
      <div className="flex justify-between gap-4">
        <dt className="text-ink-muted">Deposit still held</dt>
        <dd className="font-mono">{money(bill.depositBalanceMinor)}</dd>
      </div>
      <div className="flex justify-between gap-4">
        <dt className="text-ink-muted">Stay bill balance</dt>
        <dd className="font-mono">{money(bill.stayBalanceDueMinor)}</dd>
      </div>
      {bill.otherUnpaidBills.length > 0 && (
        <div className="flex justify-between gap-4">
          <dt className="text-ink-muted">
            Other unpaid bills ({bill.otherUnpaidBills.length}, listed below)
          </dt>
          <dd className="font-mono">{money(bill.otherUnpaidMinor)}</dd>
        </div>
      )}
      <div className="flex justify-between gap-4 border-t border-border pt-2 font-semibold">
        <dt>Balance due</dt>
        <dd className={`font-mono ${bill.balanceDueMinor > 0 ? 'text-critical' : ''}`}>{money(bill.balanceDueMinor)}</dd>
      </div>
    </dl>
  );
}

// Other final bills of the patient still unpaid (walk-in lab or imaging ...). They are part of the
// balance due and must be paid, or cleared with a reason, before discharge. The link needs billing.read.
export function OtherUnpaidBills({ bill }: { bill: IpdRunningBillDetail }) {
  const { hospital } = useSessionInfo();
  const canReadBilling = usePermission('billing.read');
  if (bill.otherUnpaidBills.length === 0) return null;
  return (
    <section aria-label="Other unpaid bills" className="flex flex-col gap-2">
      <h3 className="text-label font-semibold">Other unpaid bills</h3>
      <ul className="grid gap-1 text-body">
        {bill.otherUnpaidBills.map((b) => (
          <li key={b.id} className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {canReadBilling ? (
                <Link href={`/billing/${b.id}`} className="font-mono font-medium text-primary underline">
                  {b.billNumber}
                </Link>
              ) : (
                <span className="font-mono">{b.billNumber}</span>
              )}{' '}
              <span className="text-ink-muted">{billSourceLabel(b)}</span>
            </span>
            <span className="font-mono text-critical">{formatMoney(b.dueMinor, hospital.currency)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

// Draft bills of the patient (walk-in consultation, lab ...) not finished yet. Discharge is refused
// until each is finalised or cancelled; nothing is due on a draft, so they are outside the balance due.
export function DraftBills({ bill }: { bill: IpdRunningBillDetail }) {
  const { hospital } = useSessionInfo();
  const canReadBilling = usePermission('billing.read');
  if (bill.draftBills.length === 0) return null;
  return (
    <section aria-label="Draft bills" className="flex flex-col gap-2">
      <h3 className="text-label font-semibold">Draft bills to finish</h3>
      <p className="text-caption text-ink-muted">Finalise or cancel each one before discharge. They are not in the balance due until final.</p>
      <ul className="grid gap-1 text-body">
        {bill.draftBills.map((b) => (
          <li key={b.id} className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {canReadBilling ? (
                <Link href={`/billing/${b.id}`} className="font-medium text-primary underline">
                  Draft bill
                </Link>
              ) : (
                <span>Draft bill</span>
              )}{' '}
              <span className="text-ink-muted">{billSourceLabel(b)}</span>
            </span>
            <span className="font-mono">{formatMoney(b.totalMinor, hospital.currency)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

// The running bill of a stay: tests and medicines on it, room charges counted from the bed
// assignments, and the deposit.
export function StayBillPanel({ admissionId }: { admissionId: string }) {
  const { hospital } = useSessionInfo();
  const { bill, loading, error } = useAdmissionBill(admissionId);
  const money = (minor: number) => formatMoney(minor, hospital.currency);
  const canTake = usePermission('billing.payments.record');
  const queryClient = useQueryClient();
  const [paying, setPaying] = useState<PaymentTarget | null>(null);
  const addCharge = useAddStayCharge(admissionId);
  const canCharge = usePermission('billing.bills.create');
  const canReadBilling = usePermission('billing.read');

  if (loading) return <ContentSkeleton />;
  if (error || !bill) {
    return (
      <Alert tone="critical" title="The bill could not load">
        {error}
      </Alert>
    );
  }

  const status = STATUS_WORDS[bill.billStatus];
  // While the bill is running, money taken is a deposit, used on the bill at discharge. Once the bill is
  // final it is a payment on that bill, up to what is still due.
  const final = bill.billStatus === 'FINAL' && bill.billId;
  const record = () =>
    setPaying(
      final
        ? { kind: 'PAYMENT', patientId: bill.patientId, bill: { id: bill.billId!, billNumber: bill.billNumber ?? null, dueMinor: bill.balanceDueMinor, paidMinor: bill.paidMinor }, depositBalanceMinor: bill.depositBalanceMinor }
        : { kind: 'DEPOSIT', patientId: bill.patientId, bill: null, depositBalanceMinor: bill.depositBalanceMinor },
    );
  const showRecord = canTake && bill.billStatus !== 'CANCELLED' && (!final || bill.balanceDueMinor > 0);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-section-title">{bill.billNumber ? `Bill ${bill.billNumber}` : 'Running bill'}</h2>
          <p className="text-caption text-ink-muted">Room charges: one day for each midnight in a bed, at least one day.</p>
        </div>
        <StatusPill tone={status.tone}>{status.label}</StatusPill>
      </div>
      {canCharge && bill.billStatus === 'DRAFT' && (
        <div className="flex flex-col gap-2 rounded-sm border border-border p-3">
          <ServicePicker
            onPick={(line) =>
              line.serviceId &&
              addCharge.mutate(
                { serviceId: line.serviceId, quantity: 1, note: line.name },
                { onSuccess: () => toast(`${line.name} added to the bill`) },
              )
            }
          />
          <p className="text-caption text-ink-muted">Doctor visit, nursing, procedure, medicine or test. One is added each time; it goes on the final bill.</p>
          {addCharge.isPending && <p className="text-caption text-ink-muted">Adding…</p>}
          {addCharge.error && (
            <Alert tone="critical" title="Not added">
              {addCharge.error.message}
            </Alert>
          )}
        </div>
      )}

      {bill.roomCharges.some((r) => r.tariffMissing) && (
        <Alert tone="warning" title="A bed type has no room tariff">
          Those days are charged at {money(0)}. Set the tariff in bed setup before the final bill.
        </Alert>
      )}

      <div className="overflow-x-auto rounded-sm border border-border">
        <table className="w-full text-body">
          <caption className="sr-only">Charges for this stay</caption>
          <thead className="bg-surface-sunken text-left text-label text-ink-muted">
            <tr>
              <th className={cell}>Charge</th>
              <th className={`${cell} text-right`}>Quantity</th>
              <th className={`${cell} text-right`}>Rate</th>
              <th className={`${cell} text-right`}>Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {bill.roomCharges.map((room) => (
              <tr key={`${room.bedCode}-${room.from}`}>
                <td className={cell}>
                  Room, {room.wardName} bed <span className="font-mono">{room.bedCode}</span>
                  <span className="block text-caption text-ink-muted">
                    {formatDay(room.from)} to {formatDay(room.to)}
                  </span>
                </td>
                <td className={num}>
                  {room.days} {room.days === 1 ? 'day' : 'days'}
                </td>
                <td className={num}>{money(room.dailyRateMinor)}</td>
                <td className={num}>{money(room.amountMinor)}</td>
              </tr>
            ))}
            {bill.items.map((item) => (
              <tr key={item.id}>
                <td className={cell}>
                  {item.name}
                </td>
                <td className={num}>{item.quantity}</td>
                <td className={num}>{money(item.unitPriceMinor)}</td>
                <td className={num}>{money(item.totalMinor)}</td>
              </tr>
            ))}
            {bill.roomCharges.length === 0 && bill.items.length === 0 && (
              <tr>
                <td colSpan={4} className={`${cell} text-ink-muted`}>
                  Nothing charged yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="ml-auto flex w-full max-w-sm flex-col gap-3">
        <StayBillTotals bill={bill} />
        <OtherUnpaidBills bill={bill} />
        <DraftBills bill={bill} />
        {showRecord && (
          <div className="flex flex-col gap-1">
            <Button variant="primary" onClick={record}>
              <Wallet size={18} aria-hidden /> {final ? 'Record payment' : 'Record payment (deposit)'}
            </Button>
            {!final && <p className="text-caption text-ink-muted">Money taken now is held as a deposit and used on this bill at discharge. Any extra can be refunded.</p>}
          </div>
        )}
      </div>
      {canReadBilling && (
      <section aria-label="Receipts" className="flex flex-col gap-2">
        <h3 className="text-section-title">Receipts</h3>
        <p className="text-caption text-ink-muted">Every deposit and payment taken for this patient, on any day. Each one has its own receipt to print.</p>
        <PatientReceipts patientId={bill.patientId} />
      </section>
      )}
      <PaymentDialog target={paying} onClose={() => setPaying(null)} onPaid={() => queryClient.invalidateQueries({ queryKey: ipdKeys.bill(admissionId) })} />
    </div>
  );
}
