"use client";

import { useState, useSyncExternalStore } from "react";
import { PAYMENT_MODE_LABELS, useShiftCash } from "@/features/billing";
import { useHospital } from "@/features/settings";
import { Alert } from "@/shared/components/alert";
import { Card } from "@/shared/components/card";
import { DatePicker } from "@/shared/components/date-picker";
import { Field, Input } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { PrintLayout } from "@/shared/components/print-layout";
import { PanelLoader } from "@/shared/components/skeleton";
import { formatDateTime, formatMoney, todayIn } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";

const noSubscribe = () => () => {};

// The UTC instant (ISO) of a local date and time in the hospital's time zone.
export function zonedInstant(timeZone: string, day: string, time: string) {
  const naive = new Date(`${day}T${time}:00Z`);
  if (Number.isNaN(naive.getTime())) return null;
  const offset = (at: Date) => {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(at);
    const get = (type: string) => Number(parts.find((p) => p.type === type)!.value);
    return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second")) - Math.floor(at.getTime() / 1000) * 1000;
  };
  // Two passes settle the offset on days the clocks change.
  let at = new Date(naive.getTime() - offset(naive));
  at = new Date(naive.getTime() - offset(at));
  return at.toISOString();
}

// What the signed-in desk user took in and paid out during a shift, by payment mode, to print and hand over with the cash.
export function ShiftCashPage() {
  const { hospital: session, userName } = useSessionInfo();
  const hospital = useHospital();
  const today = useSyncExternalStore(noSubscribe, () => todayIn(session.timezone), () => "");
  const [chosenDay, setChosenDay] = useState("");
  const [start, setStart] = useState("08:00");
  const [end, setEnd] = useState("20:00");
  const day = chosenDay || today;

  const from = day && start ? zonedInstant(session.timezone, day, start) : null;
  const to = day && end ? zonedInstant(session.timezone, day, end) : null;
  const valid = from !== null && to !== null && to > from;
  const shift = useShiftCash(valid ? { from, to } : null);
  const d = shift.data;

  return (
    <>
      <PageHeader title="Shift cash" description="End-of-shift handover: what you collected by cash, card and UPI" />
      <p className="mb-4 max-w-3xl text-label text-ink-muted print:hidden">
        At the end of your shift, count the cash drawer against the Cash row below, print this sheet, and hand it over with the cash to the cashier or accounts. Card and UPI should match the machine and UPI app totals. Refunds you gave are taken off.
      </p>
      <div className="print:hidden">
        <Card title="Shift">
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Day" htmlFor="shift-day">
              <DatePicker id="shift-day" value={day} max={today} onChange={(e) => setChosenDay(e.target.value)} />
            </Field>
            <Field label="From" htmlFor="shift-from">
              <Input id="shift-from" type="time" value={start} onChange={(e) => setStart(e.target.value)} />
            </Field>
            <Field label="Until" htmlFor="shift-until">
              <Input id="shift-until" type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
            </Field>
          </div>
          {!valid && day && (
            <div className="mt-3">
              <Alert tone="warning" title="Check the times">
                The end of the shift must be after its start.
              </Alert>
            </div>
          )}
        </Card>
      </div>

      {shift.isError && (
        <Alert tone="critical" title="The summary could not load">
          {shift.error.message}
        </Alert>
      )}
      {valid && !shift.isError && (!d || hospital.isPending || hospital.isError) ? (
        <PanelLoader label="Loading the shift summary" />
      ) : (
        d &&
        hospital.data && (
          <PrintLayout hospital={hospital.data} title="Shift cash summary" subtitle={`${userName}, ${formatDateTime(d.from, session.timezone)} to ${formatDateTime(d.to, session.timezone)}`}>
            <table className="w-full text-left">
              <caption className="sr-only">Shift cash by payment mode</caption>
              <thead>
                <tr className="text-label text-ink-muted">
                  <th scope="col" className="py-1 font-medium">Mode</th>
                  <th scope="col" className="py-1 text-right font-medium">Receipts</th>
                  <th scope="col" className="py-1 text-right font-medium">Received</th>
                  <th scope="col" className="py-1 text-right font-medium">Refunded</th>
                  <th scope="col" className="py-1 text-right font-medium">Net</th>
                </tr>
              </thead>
              <tbody className="font-mono">
                {d.byMode.map((m) => (
                  <tr key={m.mode} className="border-t border-border">
                    <th scope="row" className="py-1.5 font-sans font-medium">{PAYMENT_MODE_LABELS[m.mode]}</th>
                    <td className="py-1.5 text-right">{m.count}</td>
                    <td className="py-1.5 text-right">{formatMoney(m.receivedMinor, session.currency)}</td>
                    <td className="py-1.5 text-right">{formatMoney(m.refundedMinor, session.currency)}</td>
                    <td className="py-1.5 text-right">{formatMoney(m.netMinor, session.currency)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-border-strong font-semibold">
                  <th scope="row" className="py-2">Total</th>
                  <td />
                  <td className="py-2 text-right font-mono">{formatMoney(d.receivedMinor, session.currency)}</td>
                  <td className="py-2 text-right font-mono">{formatMoney(d.refundedMinor, session.currency)}</td>
                  <td className="py-2 text-right font-mono">{formatMoney(d.netMinor, session.currency)}</td>
                </tr>
              </tfoot>
            </table>
            <p className="mt-6 text-[9pt] text-ink-muted">Counts payments you recorded in this period. Money moved from a patient&apos;s deposit is not included.</p>
            <div className="mt-10 flex justify-between text-[9pt]">
              <span>Handed over by: {userName}</span>
              <span>Received by: ____________________</span>
            </div>
          </PrintLayout>
        )
      )}
    </>
  );
}
