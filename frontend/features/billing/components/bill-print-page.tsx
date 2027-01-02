"use client";

import { useHospital } from "@/features/settings";
import { Alert } from "@/shared/components/alert";
import { PrintLayout } from "@/shared/components/print-layout";
import { PageSkeleton } from "@/shared/components/skeleton";
import { ApiError } from "@/shared/lib/api-client";
import { formatAge, formatDate, formatMoney, formatPhone, formatRate } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { amountInWords, taxableValueOf, taxSummary } from "../gst";
import { useBill, usePayments } from "../hooks/use-billing";
import { BILL_ITEM_CATEGORY_LABELS, PAYMENT_KIND_LABELS, PAYMENT_MODE_LABELS, type BillDetail, type BillItem, billNoteText } from "../types";
import { groupByHead } from "./bill-head-summary";

const cell = "border border-border-strong px-1.5 py-1";
const num = `${cell} text-right font-mono whitespace-nowrap`;

function LineRow({ item, index, money }: { item: BillItem; index: number; money: (minor: number) => string }) {
  return (
    <tr>
      <td className={`${cell} font-mono`}>{index}</td>
      <td className={cell}>{item.name}</td>
      <td className={`${cell} font-mono`}>{item.hsnSac ?? "—"}</td>
      <td className={num}>{item.quantity}</td>
      <td className={num}>{money(item.unitPriceMinor)}</td>
      <td className={num}>{item.discountMinor > 0 ? money(item.discountMinor) : "—"}</td>
      <td className={num}>{money(taxableValueOf(item))}</td>
      <td className={num}>{item.taxRateBasisPoints > 0 ? formatRate(item.taxRateBasisPoints) : "Nil"}</td>
      <td className={num}>{money(item.taxMinor)}</td>
      <td className={num}>{money(item.totalMinor)}</td>
    </tr>
  );
}

// An inpatient bill: lines under each head (room, doctor, medicines ...) with the head's subtotal.
function LinesByHead({ bill, money }: { bill: BillDetail; money: (minor: number) => string }) {
  let n = 0;
  return (
    <table className="w-full border-collapse text-[9pt]" aria-label="Services billed">
      <thead>
        <tr className="text-left">
          <th className={cell}>#</th>
          <th className={cell}>Service</th>
          <th className={cell}>HSN/SAC</th>
          <th className={`${cell} text-right`}>Qty</th>
          <th className={`${cell} text-right`}>Rate</th>
          <th className={`${cell} text-right`}>Discount</th>
          <th className={`${cell} text-right`}>Taxable value</th>
          <th className={`${cell} text-right`}>GST</th>
          <th className={`${cell} text-right`}>GST amount</th>
          <th className={`${cell} text-right`}>Amount</th>
        </tr>
      </thead>
      {groupByHead(bill.items, bill.heads).map((g) => (
        <tbody key={g.head}>
          <tr>
            <th colSpan={10} scope="colgroup" className={`${cell} text-left font-bold uppercase`}>
              {g.label}
            </th>
          </tr>
          {g.items.map((item) => (
            <LineRow key={item.id} item={item} index={++n} money={money} />
          ))}
          <tr className="font-bold">
            <td className={cell} colSpan={9}>
              Subtotal, {g.label.toLowerCase()}
            </td>
            <td className={num}>{money(bill.heads.find((h) => h.head === g.head)!.totalMinor)}</td>
          </tr>
        </tbody>
      ))}
    </table>
  );
}

// Head-wise summary of an inpatient bill and who pays what.
function HeadSummary({ bill, money, interim }: { bill: BillDetail; money: (minor: number) => string; interim: boolean }) {
  const p = bill.payable;
  return (
    <table className="w-full border-collapse text-[9pt]" aria-label="Summary by head">
      <caption className="pb-1 text-left text-[9pt] font-bold uppercase">Summary by head</caption>
      <thead>
        <tr>
          <th className={`${cell} text-left`}>Head</th>
          <th className={`${cell} text-right`}>Gross</th>
          <th className={`${cell} text-right`}>Discount</th>
          <th className={`${cell} text-right`}>GST</th>
          <th className={`${cell} text-right`}>Amount</th>
        </tr>
      </thead>
      <tbody>
        {bill.heads.map((h) => (
          <tr key={h.head}>
            <td className={cell}>{h.label}</td>
            <td className={num}>{money(h.grossMinor)}</td>
            <td className={num}>{h.discountMinor > 0 ? money(h.discountMinor) : "—"}</td>
            <td className={num}>{money(h.taxMinor)}</td>
            <td className={num}>{money(h.totalMinor)}</td>
          </tr>
        ))}
        <tr className="font-bold">
          <td className={cell} colSpan={4}>
            Bill total
          </td>
          <td className={num}>{money(p.totalMinor)}</td>
        </tr>
        {p.payerShareMinor > 0 && (
          <tr>
            <td className={cell} colSpan={4}>
              Payable by {bill.payer.name ?? "payer"}
            </td>
            <td className={num}>{money(p.payerShareMinor)}</td>
          </tr>
        )}
        {interim ? (
          <>
            <tr>
              <td className={cell} colSpan={4}>
                Deposit held
              </td>
              <td className={num}>{money(bill.depositHeldMinor)}</td>
            </tr>
            <tr>
              <td className={cell} colSpan={4}>
                Receipts so far
              </td>
              <td className={num}>{money(p.depositAppliedMinor + p.otherPaidMinor)}</td>
            </tr>
          </>
        ) : (
          <tr>
            <td className={cell} colSpan={4}>
              Deposit used
            </td>
            <td className={num}>{money(p.depositAppliedMinor)}</td>
          </tr>
        )}
        {p.otherPaidMinor > 0 && (
          <tr>
            <td className={cell} colSpan={4}>
              Other payments
            </td>
            <td className={num}>{money(p.otherPaidMinor)}</td>
          </tr>
        )}
        <tr className="font-bold">
          <td className={cell} colSpan={4}>
            Payable by patient
          </td>
          <td className={num}>{money(p.patientPayableMinor)}</td>
        </tr>
        {interim && (
          <tr className="font-bold">
            <td className={cell} colSpan={4}>
              Balance after deposit
            </td>
            <td className={num}>{money(Math.max(0, p.patientPayableMinor - bill.depositHeldMinor))}</td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

function Lines({ bill, money }: { bill: BillDetail; money: (minor: number) => string }) {
  return (
    <table className="w-full border-collapse text-[9pt]" aria-label="Services billed">
      <thead>
        <tr className="text-left">
          <th className={cell}>#</th>
          <th className={cell}>Service</th>
          <th className={cell}>HSN/SAC</th>
          <th className={`${cell} text-right`}>Qty</th>
          <th className={`${cell} text-right`}>Rate</th>
          <th className={`${cell} text-right`}>Discount</th>
          <th className={`${cell} text-right`}>Taxable value</th>
          <th className={`${cell} text-right`}>GST</th>
          <th className={`${cell} text-right`}>GST amount</th>
          <th className={`${cell} text-right`}>Amount</th>
        </tr>
      </thead>
      <tbody>
        {bill.items.map((item, index) => (
          <tr key={item.id}>
            <td className={`${cell} font-mono`}>{index + 1}</td>
            <td className={cell}>
              {item.name}
              <span className="block text-[8pt]">
                {BILL_ITEM_CATEGORY_LABELS[item.category] ?? "Other"}
                {item.includedInPackage ? ", included in your package" : ""}
              </span>
            </td>
            <td className={`${cell} font-mono`}>{item.hsnSac ?? "—"}</td>
            <td className={num}>{item.quantity}</td>
            <td className={num}>{money(item.unitPriceMinor)}</td>
            <td className={num}>{item.discountMinor > 0 ? money(item.discountMinor) : "—"}</td>
            <td className={num}>{money(taxableValueOf(item))}</td>
            <td className={num}>{item.taxRateBasisPoints > 0 ? formatRate(item.taxRateBasisPoints) : "Nil"}</td>
            <td className={num}>{money(item.taxMinor)}</td>
            <td className={num}>{money(item.totalMinor)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// GST summary by rate, intra-state: each rate's tax split equally into CGST and SGST.
function TaxSummary({ bill, money }: { bill: BillDetail; money: (minor: number) => string }) {
  const summary = taxSummary(bill.items);
  return (
    <table className="w-full border-collapse text-[9pt]" aria-label="GST summary">
      <caption className="pb-1 text-left text-[9pt] font-bold uppercase">GST summary</caption>
      <thead>
        <tr>
          <th className={`${cell} text-left`}>GST rate</th>
          <th className={`${cell} text-right`}>Taxable value</th>
          <th className={`${cell} text-right`}>CGST</th>
          <th className={`${cell} text-right`}>SGST</th>
          <th className={`${cell} text-right`}>Total tax</th>
        </tr>
      </thead>
      <tbody>
        {summary.rows.map((r) => (
          <tr key={r.rateBasisPoints}>
            <td className={`${cell} font-mono`}>{r.rateBasisPoints > 0 ? formatRate(r.rateBasisPoints) : "Nil"}</td>
            <td className={num}>{money(r.taxableMinor)}</td>
            <td className={num}>
              {money(r.cgstMinor)}
              {r.rateBasisPoints > 0 && <span className="text-[7.5pt]"> @ {formatRate(r.rateBasisPoints / 2)}</span>}
            </td>
            <td className={num}>
              {money(r.sgstMinor)}
              {r.rateBasisPoints > 0 && <span className="text-[7.5pt]"> @ {formatRate(r.rateBasisPoints / 2)}</span>}
            </td>
            <td className={num}>{money(r.taxMinor)}</td>
          </tr>
        ))}
        <tr className="font-bold">
          <td className={cell}>Total</td>
          <td className={num}>{money(summary.taxableMinor)}</td>
          <td className={num}>{money(summary.cgstMinor)}</td>
          <td className={num}>{money(summary.sgstMinor)}</td>
          <td className={num}>{money(summary.taxMinor)}</td>
        </tr>
      </tbody>
    </table>
  );
}

// In plain words, before the tax detail: what the money is for and what is still to pay.
function PayingFor({ bill, money }: { bill: BillDetail; money: (minor: number) => string }) {
  const due = bill.payer.kind !== "SELF" && bill.payer.shareMinor > 0 ? bill.patientDueMinor : bill.dueMinor;
  return (
    <section aria-label="What you are paying for" className="border border-border-strong p-2 text-[9.5pt]">
      <p className="font-bold uppercase">What you are paying for</p>
      {/* A stay bill has its own summary by head further down. */}
      {bill.source !== "IPD" && (
        <ul>
          {bill.heads.map((h) => (
            <li key={h.head} className="flex justify-between gap-4">
              <span>
                {h.label} ({h.itemCount} {h.itemCount === 1 ? "item" : "items"})
              </span>
              <span className="font-mono">{money(h.totalMinor)}</span>
            </li>
          ))}
        </ul>
      )}
      {bill.status === "FINAL" && (
        <p className="mt-1 border-t border-border-strong pt-1 font-bold">
          {due > 0 ? `Still to pay: ${money(due)}` : "Paid in full. Nothing more to pay."}
        </p>
      )}
    </section>
  );
}

function Totals({ bill, money }: { bill: BillDetail; money: (minor: number) => string }) {
  const { cgstMinor, sgstMinor } = taxSummary(bill.items);
  const row = (label: string, value: string, strong = false) => (
    <div className={`flex justify-between gap-6 ${strong ? "border-t border-ink pt-1 text-[11pt] font-bold" : ""}`}>
      <dt>{label}</dt>
      <dd className="font-mono">{value}</dd>
    </div>
  );
  return (
    <dl className="flex min-w-64 flex-col gap-0.5 text-[9.5pt]" aria-label="Bill totals">
      {row("Subtotal", money(bill.subtotalMinor))}
      {bill.discountMinor > 0 && row("Discount", `−${money(bill.discountMinor)}`)}
      {row("Taxable value", money(bill.subtotalMinor - bill.discountMinor))}
      {row("CGST", money(cgstMinor))}
      {row("SGST", money(sgstMinor))}
      {row("Total", money(bill.totalMinor), true)}
      {bill.creditedMinor > 0 && row("Credit notes", `−${money(bill.creditedMinor)}`)}
      {bill.payer.kind !== "SELF" && bill.payer.shareMinor > 0 && row(`Payable by ${bill.payer.name ?? "payer"}`, money(bill.payer.shareMinor))}
      {bill.status === "FINAL" && row("Paid", money(bill.paidMinor))}
      {bill.status === "FINAL" &&
        (bill.payer.kind !== "SELF" && bill.payer.shareMinor > 0
          ? row(bill.patientDueMinor > 0 ? "Payable by patient" : "Nothing due from patient", money(bill.patientDueMinor))
          : row(bill.dueMinor > 0 ? "Balance due" : "Nothing due", money(bill.dueMinor)))}
    </dl>
  );
}

// "From deposit" says nothing about what the family handed over: list those receipts too.
function DepositsPaid({ bill, tz, money }: { bill: BillDetail; tz: string; money: (minor: number) => string }) {
  const payments = usePayments({ page: 1, pageSize: 50, patientId: bill.patient.id });
  const until = bill.finalisedAt ? Date.parse(bill.finalisedAt) : Number.POSITIVE_INFINITY;
  const deposits = (payments.data?.data ?? []).filter((p) => p.kind === "DEPOSIT" && Date.parse(p.receivedAt) >= Date.parse(bill.createdAt) - 60_000 && Date.parse(p.receivedAt) <= until);
  if (deposits.length === 0) return null;
  return (
    <p className="text-[9pt]">
      <span className="font-bold">Deposits paid: </span>
      {deposits.map((p) => `${p.receiptNumber} on ${formatDate(p.receivedAt, tz)}, ${money(p.amountMinor)}`).join("; ")}
    </p>
  );
}

// The printed bill: hospital header, patient and bill details, the lines with taxable value and
// GST rate, the GST summary (CGST and SGST), totals, the amount in words and the receipts.
export function BillPrintPage({ billId }: { billId: string }) {
  const { hospital: session } = useSessionInfo();
  const bill = useBill(billId);
  const hospital = useHospital();

  if (bill.isPending || hospital.isPending) return <PageSkeleton />;
  if (bill.isError) {
    const missing = bill.error instanceof ApiError && bill.error.status === 404;
    return (
      <Alert tone={missing ? "warning" : "critical"} title={missing ? "Bill not found" : "Bill could not load"}>
        {missing ? "Go back to Bills and search again." : bill.error.message}
      </Alert>
    );
  }
  if (hospital.isError) {
    return (
      <Alert tone="critical" title="Hospital details could not load">
        {hospital.error.message}
      </Alert>
    );
  }

  const b = bill.data;
  const money = (minor: number) => formatMoney(minor, session.currency);
  const tz = session.timezone;
  const interim = b.status === "DRAFT" && b.source === "IPD";
  if (b.status === "DRAFT" && !interim) {
    return (
      <Alert tone="warning" title="Draft bills are not printed">
        Finalise the bill first. A bill gets its number and becomes a tax invoice when it is finalised.
      </Alert>
    );
  }
  const title = interim ? "Interim bill" : b.taxMinor > 0 ? "Tax invoice" : "Bill of supply";

  return (
    <PrintLayout
      hospital={hospital.data}
      title={title}
      subtitle={b.status === "CANCELLED" ? "Cancelled" : interim ? "Not final" : undefined}
      backHref={`/billing/${b.id}`}
      backLabel="Back to bill"
    >
      <div className="flex flex-col gap-4 text-[10pt] leading-normal">
        {interim && (
          <p className="border-2 border-ink p-2 text-center font-bold uppercase">Not final: charges so far, the stay is still running. This is not a tax invoice.</p>
        )}
        {b.status === "CANCELLED" && (
          <p className="border-2 border-ink p-2 text-center font-bold uppercase">
            Cancelled{b.cancelledAt ? ` on ${formatDate(b.cancelledAt, tz)}` : ""}: {b.cancelReason}
          </p>
        )}
        <div className="grid grid-cols-2 gap-4 text-[9.5pt]">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3">
            <dt className="font-bold">Patient</dt>
            <dd>{b.patient.fullName}</dd>
            <dt className="font-bold">MRN</dt>
            <dd className="font-mono">{b.patient.mrn}</dd>
            {b.patientDetails.dateOfBirth && (
              <>
                <dt className="font-bold">Age / sex</dt>
                <dd>
                  {formatAge(b.patientDetails.dateOfBirth)}
                  {b.patientDetails.gender ? ` / ${b.patientDetails.gender.charAt(0)}${b.patientDetails.gender.slice(1).toLowerCase()}` : ""}
                </dd>
              </>
            )}
            {b.patientDetails.phone && (
              <>
                <dt className="font-bold">Phone</dt>
                <dd className="font-mono">{formatPhone(b.patientDetails.phone)}</dd>
              </>
            )}
            {b.patientDetails.address && (
              <>
                <dt className="font-bold">Address</dt>
                <dd>{b.patientDetails.address}</dd>
              </>
            )}
          </dl>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3">
            <dt className="font-bold">Bill no.</dt>
            <dd className="font-mono">{b.billNumber ?? "Not numbered yet"}</dd>
            <dt className="font-bold">Date</dt>
            <dd className="font-mono">{formatDate(b.finalisedAt ?? b.createdAt, tz)}</dd>
            {interim && (
              <>
                <dt className="font-bold">Printed on</dt>
                <dd className="font-mono">{formatDate(new Date().toISOString(), tz)}</dd>
              </>
            )}
            {b.stay && (
              <>
                {b.stay.doctorName && (
                  <>
                    <dt className="font-bold">Treating doctor</dt>
                    <dd>{b.stay.doctorName}</dd>
                  </>
                )}
                {b.stay.departmentName && (
                  <>
                    <dt className="font-bold">Department</dt>
                    <dd>{b.stay.departmentName}</dd>
                  </>
                )}
                <dt className="font-bold">Admitted</dt>
                <dd className="font-mono">{formatDate(b.stay.admittedAt, tz)}</dd>
                <dt className="font-bold">{b.stay.dischargedAt ? "Discharged" : "Discharge"}</dt>
                <dd className="font-mono">{b.stay.dischargedAt ? formatDate(b.stay.dischargedAt, tz) : "Not yet"}</dd>
              </>
            )}
            {hospital.data.state && (
              <>
                <dt className="font-bold">Place of supply</dt>
                <dd>{hospital.data.state}</dd>
              </>
            )}
          </dl>
        </div>

        {!interim && b.status !== "CANCELLED" && b.heads.length > 0 && <PayingFor bill={b} money={money} />}

        {b.source === "IPD" && b.heads.length > 0 ? <LinesByHead bill={b} money={money} /> : <Lines bill={b} money={money} />}
        {b.source === "IPD" && b.heads.length > 0 && <HeadSummary bill={b} money={money} interim={interim} />}

        <div className="flex flex-wrap items-start justify-between gap-6">
          <div className="min-w-0 flex-1">
            <TaxSummary bill={b} money={money} />
          </div>
          <Totals bill={b} money={money} />
        </div>

        <p className="text-[9.5pt]">
          <span className="font-bold">Amount in words: </span>
          {amountInWords(b.totalMinor)}
        </p>
        {b.tariff && <p className="text-[9pt]">Tariff: {b.tariff.name}</p>}
        {b.discountReason && <p className="text-[9pt]">Discount: {b.discountReason}</p>}
        {b.note && <p className="text-[9pt]">Note: {billNoteText(b.note)}</p>}

        {b.payments.some((p) => p.mode === "ADVANCE") && <DepositsPaid bill={b} tz={tz} money={money} />}

        {b.payments.length > 0 && (
          <table className="w-full border-collapse text-[9pt]" aria-label="Receipts">
            <caption className="pb-1 text-left text-[9pt] font-bold uppercase">Receipts</caption>
            <thead>
              <tr>
                <th className={`${cell} text-left`}>Receipt</th>
                <th className={`${cell} text-left`}>Date</th>
                <th className={`${cell} text-left`}>Kind</th>
                <th className={`${cell} text-left`}>Mode</th>
                <th className={`${cell} text-right`}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {b.payments.map((p) => (
                <tr key={p.id}>
                  <td className={`${cell} font-mono`}>{p.receiptNumber}</td>
                  <td className={`${cell} font-mono`}>{formatDate(p.receivedAt, tz)}</td>
                  <td className={cell}>{PAYMENT_KIND_LABELS[p.kind]}</td>
                  <td className={cell}>{PAYMENT_MODE_LABELS[p.mode]}</td>
                  <td className={num}>
                    {p.kind === "REFUND" ? "−" : ""}
                    {money(p.amountMinor)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <div className="mt-8 flex items-end justify-between text-[9pt]">
          <span>{b.finalisedBy?.name ? `Prepared by ${b.finalisedBy.name}` : ""}</span>
          <span className="border-t border-ink px-6 pt-1">Authorised signatory</span>
        </div>
      </div>
    </PrintLayout>
  );
}
