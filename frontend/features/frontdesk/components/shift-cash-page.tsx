"use client";

import { useState, useSyncExternalStore } from "react";
import { PAYMENT_MODE_LABELS, useShiftCash, useShiftHandovers, useSignOffShift } from "@/features/billing";
import { useHospital } from "@/features/settings";
import { Button } from "@/shared/components/button";
import { Alert } from "@/shared/components/alert";
import { Card } from "@/shared/components/card";
import { DatePicker } from "@/shared/components/date-picker";
import { Field, Input } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { PrintLayout } from "@/shared/components/print-layout";
import { PanelLoader } from "@/shared/components/skeleton";
import { formatDateTime, formatMoney, todayIn } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";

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

// Quick shifts, in hospital time. Night runs past midnight into the next day.
export const SHIFT_PRESETS = [
  { key: "morning", label: "Morning 08:00-14:00", from: "08:00", to: "14:00" },
  { key: "evening", label: "Evening 14:00-20:00", from: "14:00", to: "20:00" },
  { key: "night", label: "Night 20:00-08:00", from: "20:00", to: "08:00" },
] as const;

// The whole rupees typed in a cash box, in paise; null when empty or not a number.
export function rupeesToMinor(text: string) {
  const n = Number(text.trim());
  return text.trim() === "" || !Number.isFinite(n) || n < 0 ? null : Math.round(n * 100);
}

// Next calendar day as YYYY-MM-DD.
function nextDay(day: string) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

// What the signed-in desk user took in and paid out during a shift, by payment mode, to print and hand over with the cash.
// Opening cash, counted cash and the difference from what the payments say should be in the drawer.
export function CashReconcile({ expectedMinor, opening, counted, signedBy, onOpening, onCounted, onSignedBy, currency }: {
  expectedMinor: number;
  opening: string;
  counted: string;
  signedBy: string;
  onOpening: (v: string) => void;
  onCounted: (v: string) => void;
  onSignedBy: (v: string) => void;
  currency: string;
}) {
  const open = rupeesToMinor(opening) ?? 0;
  const count = rupeesToMinor(counted);
  const shouldHave = open + expectedMinor;
  const diff = count === null ? null : count - shouldHave;
  return (
    <section aria-label="Cash count" className="mt-6 border-t border-border-strong pt-4">
      <h3 className="mb-2 font-semibold">Cash count</h3>
      <div className="grid gap-3 sm:grid-cols-3 print:hidden">
        <Field label="Opening cash (in the drawer at the start)" htmlFor="cash-opening">
          <Input id="cash-opening" inputMode="decimal" className="font-mono" value={opening} onChange={(e) => onOpening(e.target.value)} />
        </Field>
        <Field label="Counted cash (in the drawer now)" htmlFor="cash-counted">
          <Input id="cash-counted" inputMode="decimal" className="font-mono" value={counted} onChange={(e) => onCounted(e.target.value)} />
        </Field>
        <Field label="Signed off by" htmlFor="cash-signed">
          <Input id="cash-signed" value={signedBy} onChange={(e) => onSignedBy(e.target.value)} />
        </Field>
      </div>
      <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 font-mono">
        <dt className="font-sans">Opening cash</dt>
        <dd className="text-right">{formatMoney(open, currency)}</dd>
        <dt className="font-sans">Cash taken this shift, net</dt>
        <dd className="text-right">{formatMoney(expectedMinor, currency)}</dd>
        <dt className="font-sans font-medium">Should be in the drawer</dt>
        <dd className="text-right font-semibold">{formatMoney(shouldHave, currency)}</dd>
        <dt className="font-sans">Counted cash</dt>
        <dd className="text-right">{count === null ? "Not counted" : formatMoney(count, currency)}</dd>
        <dt className="font-sans font-medium">Difference</dt>
        <dd className="text-right font-semibold">
          {diff === null ? "" : diff === 0 ? "Matches" : `${diff > 0 ? "Over by" : "Short by"} ${formatMoney(Math.abs(diff), currency)}`}
        </dd>
      </dl>
    </section>
  );
}

export function ShiftCashPage() {
  const { hospital: session, userName } = useSessionInfo();
  const hospital = useHospital();
  const today = useSyncExternalStore(noSubscribe, () => todayIn(session.timezone), () => "");
  const [chosenDay, setChosenDay] = useState("");
  const [start, setStart] = useState("08:00");
  const [end, setEnd] = useState("14:00");
  const [opening, setOpening] = useState("");
  const [counted, setCounted] = useState("");
  const [signedBy, setSignedBy] = useState("");
  const day = chosenDay || today;

  const from = day && start ? zonedInstant(session.timezone, day, start) : null;
  // A shift that ends at or before its start (night) ends the next morning.
  const overnight = end <= start;
  const to = day && end ? zonedInstant(session.timezone, overnight ? nextDay(day) : day, end) : null;
  const valid = from !== null && to !== null && to > from && start !== end;
  const shift = useShiftCash(valid ? { from, to } : null);
  const d = shift.data;
  const signOff = useSignOffShift();
  const past = useShiftHandovers({ page: 1, pageSize: 10 });
  const countedMinor = rupeesToMinor(counted);
  const save = () => {
    if (!from || !to || countedMinor === null) return;
    signOff.mutate(
      { from, to, openingCashMinor: rupeesToMinor(opening) ?? 0, countedCashMinor: countedMinor, signedOffBy: signedBy.trim() || userName },
      { onSuccess: () => toast("Shift signed off and saved"), onError: (e) => toast(e.message, "info") },
    );
  };

  return (
    <>
      <PageHeader title="Shift cash" description="End-of-shift handover: what you collected by cash, card and UPI" />
      <p className="mb-4 max-w-3xl text-label text-ink-muted print:hidden">
        At the end of your shift, count the cash drawer against the Cash row below, print this sheet, and hand it over with the cash to the cashier or accounts. Card and UPI should match the machine and UPI app totals. Refunds you gave are taken off.
      </p>
      <div className="print:hidden">
        <Card title="Shift">
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex w-full flex-wrap gap-2" role="group" aria-label="Shift">
              {SHIFT_PRESETS.map((s) => (
                <Button
                  key={s.key}
                  variant={start === s.from && end === s.to ? "primary" : "secondary"}
                  size="sm"
                  onClick={() => {
                    setStart(s.from);
                    setEnd(s.to);
                  }}
                >
                  {s.label}
                </Button>
              ))}
            </div>
            <Field label="Day" htmlFor="shift-day">
              <DatePicker id="shift-day" value={day} max={today} onChange={(e) => setChosenDay(e.target.value)} />
            </Field>
            <Field label="From" htmlFor="shift-from">
              <Input id="shift-from" type="time" value={start} onChange={(e) => setStart(e.target.value)} />
            </Field>
            <Field label="Until" htmlFor="shift-until" hint={overnight ? "The next morning" : undefined}>
              <Input id="shift-until" type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
            </Field>
          </div>
          {!valid && day && (
            <div className="mt-3">
              <Alert tone="warning" title="Check the times">
                Choose a day and both times of the shift.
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
            <CashReconcile
              expectedMinor={(d.byMode.find((m) => m.mode === "CASH")?.netMinor ?? 0)}
              opening={opening}
              counted={counted}
              signedBy={signedBy}
              onOpening={setOpening}
              onCounted={setCounted}
              onSignedBy={setSignedBy}
              currency={session.currency}
            />
            <p className="mt-6 text-[9pt] text-ink-muted">Counts payments you recorded in this period. Money moved from a patient&apos;s deposit is not included.</p>
            <div className="mt-10 flex justify-between text-[9pt]">
              <span>Handed over by: {signedBy.trim() || userName}</span>
              <span>Received by: ____________________</span>
            </div>
          </PrintLayout>
        )
      )}
      {d && (
        <div className="mt-4 flex flex-wrap items-center gap-3 print:hidden">
          <Button onClick={save} disabled={countedMinor === null || signOff.isPending || signOff.isSuccess}>
            {signOff.isSuccess ? "Signed off" : "Sign off and save"}
          </Button>
          {countedMinor === null && <span className="text-label text-ink-muted">Enter the counted cash to sign off.</span>}
        </div>
      )}

      <div className="mt-6 print:hidden">
        <Card title="Past sign-offs">
          {past.isError ? (
            <p className="text-label text-ink-muted">Past sign-offs could not load.</p>
          ) : !past.data ? (
            <PanelLoader label="Loading past sign-offs" />
          ) : past.data.data.length === 0 ? (
            <p className="text-label text-ink-muted">No shifts signed off yet.</p>
          ) : (
            <table className="w-full text-left">
              <caption className="sr-only">Past shift sign-offs</caption>
              <thead>
                <tr className="text-label text-ink-muted">
                  <th scope="col" className="py-1 font-medium">Shift</th>
                  <th scope="col" className="py-1 font-medium">Signed off by</th>
                  <th scope="col" className="py-1 text-right font-medium">Counted</th>
                  <th scope="col" className="py-1 text-right font-medium">Difference</th>
                </tr>
              </thead>
              <tbody>
                {past.data.data.map((h) => (
                  <tr key={h.id} className="border-t border-border">
                    <td className="py-1.5 font-mono">{formatDateTime(h.shiftStart, session.timezone)} to {formatDateTime(h.shiftEnd, session.timezone)}</td>
                    <td className="py-1.5">{h.signedOffBy}</td>
                    <td className="py-1.5 text-right font-mono">{formatMoney(h.countedCashMinor, session.currency)}</td>
                    <td className="py-1.5 text-right font-mono">
                      {h.differenceMinor === 0 ? "Matches" : `${h.differenceMinor > 0 ? "Over" : "Short"} ${formatMoney(Math.abs(h.differenceMinor), session.currency)}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </>
  );
}
