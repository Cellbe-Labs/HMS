import { formatMoney } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { headOfCategory, type BillHead, type BillHeadTotal, type BillPayableSummary } from "../types";

const cell = "px-3 py-2";
const num = `${cell} text-right font-mono`;

// Bill lines in head order (room, doctor, medicines ...), keeping their order inside a head.
export function groupByHead<T extends { category: string }>(items: T[], heads: Pick<BillHeadTotal, "head" | "label">[]) {
  const order = new Map<BillHead, number>(heads.map((h, i) => [h.head, i]));
  const groups = heads.map((h) => ({ ...h, items: [] as T[] }));
  for (const item of items) {
    const index = order.get(headOfCategory(item.category));
    if (index !== undefined) groups[index]!.items.push(item);
  }
  return groups.filter((g) => g.items.length > 0);
}

// The bill by head with a subtotal for each, then who pays what: the payer's share, the deposit,
// other payments and what the patient still has to pay. `final` false: figures so far.
export function BillHeadSummary({
  heads,
  payable,
  payerName,
  final,
}: {
  heads: BillHeadTotal[];
  payable: BillPayableSummary;
  payerName?: string | null;
  final: boolean;
}) {
  const { hospital } = useSessionInfo();
  const money = (minor: number) => formatMoney(minor, hospital.currency);
  const row = (label: string, value: string, strong = false) => (
    <div className={`flex justify-between gap-4 ${strong ? "border-t border-border pt-2 font-semibold" : ""}`}>
      <dt className={strong ? "" : "text-ink-muted"}>{label}</dt>
      <dd className="font-mono">{value}</dd>
    </div>
  );
  return (
    <div className="flex flex-col gap-4">
      <div className="overflow-x-auto rounded-sm border border-border">
        <table className="w-full text-body">
          <caption className="sr-only">Charges by head</caption>
          <thead className="bg-surface-sunken text-left text-label text-ink-muted">
            <tr>
              <th className={cell}>Head</th>
              <th className={`${cell} text-right`}>Lines</th>
              <th className={`${cell} text-right`}>Tax</th>
              <th className={`${cell} text-right`}>Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {heads.map((h) => (
              <tr key={h.head}>
                <td className={cell}>{h.label}</td>
                <td className={num}>{h.itemCount}</td>
                <td className={num}>{h.taxMinor > 0 ? money(h.taxMinor) : "—"}</td>
                <td className={num}>{money(h.totalMinor)}</td>
              </tr>
            ))}
            {heads.length === 0 && (
              <tr>
                <td colSpan={4} className={`${cell} text-ink-muted`}>
                  Nothing charged yet.
                </td>
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr className="border-t border-border-strong font-semibold">
              <td className={cell} colSpan={3}>
                {final ? "Bill total" : "Total so far"}
              </td>
              <td className={num}>{money(payable.totalMinor)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <dl className="ml-auto grid w-full max-w-sm gap-1 text-body" aria-label="Who pays">
        {payable.payerShareMinor > 0 && row(`Payable by ${payerName ?? "insurer or company"}`, money(payable.payerShareMinor))}
        {payable.creditedMinor > 0 && row("Credit notes", `−${money(payable.creditedMinor)}`)}
        {row("Patient share", money(payable.patientShareMinor))}
        {row(final ? "From deposit" : "From deposit, expected", money(payable.depositAppliedMinor))}
        {payable.otherPaidMinor > 0 && row("Other payments", money(payable.otherPaidMinor))}
        {row(payable.patientPayableMinor > 0 ? "Payable by patient" : "Nothing due from patient", money(payable.patientPayableMinor), true)}
      </dl>
    </div>
  );
}
