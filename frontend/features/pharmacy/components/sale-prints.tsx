"use client";

import { QrCode } from "@/shared/components/qr-code";
import { amountInWords } from "@/shared/lib/amount-in-words";
import { formatDate, formatDateTime, formatMoney } from "@/shared/lib/format";
import { PAYMENT_MODES, type PharmacySaleDetail } from "../types";

const modeLabel = (mode: string) => PAYMENT_MODES.find((m) => m.value === mode)?.label ?? mode;

// What the QR on a receipt or invoice holds: the invoice number and what was payable, so a
// cashier can scan it to find the sale.
export const saleQrValue = (s: Pick<PharmacySaleDetail, "saleNumber" | "payableMinor">) => `${s.saleNumber}|${(s.payableMinor / 100).toFixed(2)}`;

// The 80 mm roll-printer receipt for a counter sale: short lines, no tax tables.
export function ThermalReceipt({ sale: s, currency, timeZone }: { sale: PharmacySaleDetail; currency: string; timeZone: string }) {
  const money = (minor: number) => formatMoney(minor, currency);
  const row = "flex justify-between gap-2";
  return (
    <div className="flex flex-col gap-1.5 font-mono text-[8.5pt]">
      <div className="border-b border-dashed border-ink pb-1">
        <div className={row}>
          <span>Bill no.</span>
          <span>{s.saleNumber}</span>
        </div>
        <div className={row}>
          <span>Date</span>
          <span>{formatDateTime(s.createdAt, timeZone)}</span>
        </div>
        <div className={row}>
          <span>Customer</span>
          <span>{s.patientName ?? "Walk-in"}</span>
        </div>
        {s.cashierName && (
          <div className={row}>
            <span>Cashier</span>
            <span>{s.cashierName}</span>
          </div>
        )}
      </div>
      <table className="w-full" aria-label="Items">
        <thead>
          <tr className="border-b border-dashed border-ink text-left">
            <th className="font-normal">Item</th>
            <th className="text-right font-normal">Qty</th>
            <th className="text-right font-normal">Amount</th>
          </tr>
        </thead>
        <tbody>
          {s.lines.map((l) => (
            <tr key={l.id} className="align-top">
              <td>
                {l.medicineName}
                <span className="block text-[7pt] text-ink-muted">
                  B {l.batchNumber} · exp {formatDate(l.expiryDate, "UTC")}
                </span>
              </td>
              <td className="text-right">{l.quantity}</td>
              <td className="text-right">{money(l.totalMinor)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="border-t border-dashed border-ink pt-1">
        <div className={row}>
          <span>Subtotal</span>
          <span>{money(s.subtotalMinor)}</span>
        </div>
        {s.discountMinor > 0 && (
          <div className={row}>
            <span>Discount</span>
            <span>-{money(s.discountMinor)}</span>
          </div>
        )}
        <div className={row}>
          <span>GST</span>
          <span>{money(s.taxMinor)}</span>
        </div>
        {s.roundOffMinor !== 0 && (
          <div className={row}>
            <span>Round off</span>
            <span>{money(s.roundOffMinor)}</span>
          </div>
        )}
        <div className={`${row} text-[10pt] font-bold`}>
          <span>TOTAL</span>
          <span>{money(s.payableMinor)}</span>
        </div>
        {s.payments.map((p, i) => (
          <div key={i} className={row}>
            <span>{modeLabel(p.mode)}</span>
            <span>{money(p.amountMinor)}</span>
          </div>
        ))}
        {s.credit && (
          <div className={`${row} font-bold`}>
            <span>ON CREDIT: {s.credit.clientName}</span>
            <span>{money(s.credit.outstandingMinor)}</span>
          </div>
        )}
        {s.tenderedMinor != null && (
          <>
            <div className={row}>
              <span>Cash given</span>
              <span>{money(s.tenderedMinor)}</span>
            </div>
            <div className={row}>
              <span>Change</span>
              <span>{money(s.changeMinor)}</span>
            </div>
          </>
        )}
      </div>
      <p className="text-center text-[7.5pt]">{amountInWords(s.payableMinor)}</p>
      <div className="flex justify-center">
        <QrCode value={saleQrValue(s)} size="22mm" label={`Invoice ${s.saleNumber}`} />
      </div>
      <p className="text-center text-[7.5pt]">{s.terms ?? "Medicines can be returned unopened with this bill."}</p>
      <p className="text-center text-[7.5pt]">Thank you. Get well soon.</p>
    </div>
  );
}

// The slip handed over with a prescription dispense: what to take, how, and who prescribed it.
export function DispenseSlip({ sale: s, timeZone }: { sale: PharmacySaleDetail; timeZone: string }) {
  const cell = "border border-black/40 px-1.5 py-1 align-top";
  return (
    <div className="flex flex-col gap-3 text-[10pt]">
      <div className="grid grid-cols-2 gap-4 text-[9.5pt]">
        <dl className="grid grid-cols-[auto_1fr] gap-x-3">
          <dt className="font-bold">Patient</dt>
          <dd>{s.patientName ?? "Walk-in customer"}</dd>
          {s.uhid && (
            <>
              <dt className="font-bold">MRN</dt>
              <dd className="font-mono">{s.uhid}</dd>
            </>
          )}
          {s.patientPhone && (
            <>
              <dt className="font-bold">Phone</dt>
              <dd className="font-mono">{s.patientPhone}</dd>
            </>
          )}
        </dl>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3">
          <dt className="font-bold">Slip for</dt>
          <dd className="font-mono">{s.saleNumber}</dd>
          <dt className="font-bold">Date</dt>
          <dd className="font-mono">{formatDateTime(s.createdAt, timeZone)}</dd>
          {s.prescriberName && (
            <>
              <dt className="font-bold">Prescribed by</dt>
              <dd>
                {s.prescriberName}
                {s.prescriberRegistrationNumber && <span className="font-mono"> ({s.prescriberRegistrationNumber})</span>}
              </dd>
            </>
          )}
        </dl>
      </div>
      <table className="w-full border-collapse text-[9.5pt]" aria-label="Medicines dispensed">
        <thead>
          <tr className="text-left">
            <th className={cell}>Medicine</th>
            <th className={`${cell} text-right`}>Qty</th>
            <th className={cell}>How to take</th>
            <th className={cell}>Batch / expiry</th>
          </tr>
        </thead>
        <tbody>
          {s.lines.map((l) => (
            <tr key={l.id}>
              <td className={cell}>{l.medicineName}</td>
              <td className={`${cell} text-right font-mono`}>{l.quantity}</td>
              <td className={cell}>
                {l.dosage ?? "As directed by your doctor"}
                {l.instructions && <span className="block text-[8.5pt]">{l.instructions}</span>}
              </td>
              <td className={`${cell} font-mono`}>
                {l.batchNumber}
                <span className="block">{formatDate(l.expiryDate, "UTC")}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-[9pt]">Keep medicines in a cool, dry place, away from children. Finish the course unless your doctor says otherwise.</p>
      <div className="mt-6 flex justify-end text-[9pt]">
        <span className="border-t border-black px-6 pt-1 text-center">
          Dispensed by {s.pharmacistName ?? s.cashierName ?? "pharmacist"}
          {s.pharmacistRegistrationNumber && <span className="block font-mono">Reg. no. {s.pharmacistRegistrationNumber}</span>}
        </span>
      </div>
    </div>
  );
}

// One 50 x 25 mm sticker per box (a line of quantity N prints one label, for N units). Each
// label sits on its own page.
export function MedicineLabels({ sale: s }: { sale: PharmacySaleDetail }) {
  return (
    <div>
      {s.lines.map((l) => (
        <div key={l.id} className="break-after-page overflow-hidden border-b border-dashed border-border px-1 py-0.5 print:border-none" style={{ height: "22mm" }}>
          <p className="truncate text-[7.5pt] font-bold">{s.patientName ?? "Walk-in customer"}</p>
          <p className="truncate text-[7pt] font-semibold">
            {l.medicineName} x {l.quantity}
          </p>
          <p className="line-clamp-2 text-[6.5pt]">{[l.dosage, l.instructions].filter(Boolean).join(". ") || "Use as directed by your doctor"}</p>
          <p className="font-mono text-[6pt]">
            B {l.batchNumber} · Exp {formatDate(l.expiryDate, "UTC")}
            {l.mrpMinor > 0 ? ` · MRP ${formatMoney(l.mrpMinor)}` : ""}
          </p>
        </div>
      ))}
    </div>
  );
}
