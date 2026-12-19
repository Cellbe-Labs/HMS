// Bill heads: the sections an inpatient bill is printed in, in the order Indian hospital bills and
// insurer claim forms list them (docs/plans/2026-12-18-ipd-bill-charge-heads.md). Each bill line's
// category maps to one head; an unknown category falls under Miscellaneous.

export const BILL_HEADS = [
  { head: 'REGISTRATION', label: 'Registration and admission', categories: ['REGISTRATION'] },
  { head: 'ROOM', label: 'Room charges', categories: ['ROOM'] },
  { head: 'ICU', label: 'ICU charges', categories: ['ICU'] },
  { head: 'NURSING', label: 'Nursing care', categories: ['NURSING'] },
  { head: 'DOCTOR', label: 'Doctor visits and consultation', categories: ['CONSULTATION', 'DOCTOR_VISIT'] },
  { head: 'SURGEON_FEE', label: 'Surgeon fees', categories: ['SURGEON_FEE'] },
  { head: 'ANAESTHESIA', label: 'Anaesthesia', categories: ['ANAESTHESIA'] },
  { head: 'OT', label: 'Operation theatre', categories: ['OT'] },
  { head: 'PROCEDURE', label: 'Procedures', categories: ['PROCEDURE'] },
  { head: 'LAB', label: 'Laboratory', categories: ['LAB_TEST'] },
  { head: 'IMAGING', label: 'Radiology and imaging', categories: ['IMAGING'] },
  { head: 'PHARMACY', label: 'Medicines', categories: ['PHARMACY'] },
  { head: 'INJECTION_IV', label: 'Injections and IV fluids', categories: ['INJECTION_IV'] },
  { head: 'CONSUMABLE', label: 'Consumables', categories: ['CONSUMABLE'] },
  { head: 'IMPLANT', label: 'Implants', categories: ['IMPLANT'] },
  { head: 'BLOOD', label: 'Blood and blood products', categories: ['BLOOD'] },
  { head: 'DIET', label: 'Diet', categories: ['DIET'] },
  { head: 'EQUIPMENT', label: 'Equipment', categories: ['EQUIPMENT'] },
  { head: 'PHYSIOTHERAPY', label: 'Physiotherapy', categories: ['PHYSIOTHERAPY'] },
  { head: 'AMBULANCE', label: 'Ambulance', categories: ['AMBULANCE'] },
  { head: 'MISC', label: 'Miscellaneous', categories: ['OTHER', 'MISC'] },
] as const;

export type BillHead = (typeof BILL_HEADS)[number]['head'];

const headOfCategory = new Map<string, BillHead>(BILL_HEADS.flatMap((h) => h.categories.map((c) => [c, h.head] as const)));

export function headOf(category: string): BillHead {
  return headOfCategory.get(category) ?? 'MISC';
}

export interface HeadLine {
  category: string;
  quantity: number;
  unitPriceMinor: number;
  discountMinor?: number;
  taxMinor?: number;
  totalMinor: number;
}

export interface HeadTotal {
  head: BillHead;
  label: string;
  itemCount: number;
  // Quantity x price, before discount and tax.
  grossMinor: number;
  discountMinor: number;
  taxMinor: number;
  totalMinor: number;
}

// One row per head that has lines, in bill order. The head totals add up to the lines' total.
export function headTotals(lines: HeadLine[]): HeadTotal[] {
  const byHead = new Map<BillHead, HeadTotal>();
  for (const l of lines) {
    const head = headOf(l.category);
    const row = byHead.get(head) ?? {
      head,
      label: BILL_HEADS.find((h) => h.head === head)!.label,
      itemCount: 0,
      grossMinor: 0,
      discountMinor: 0,
      taxMinor: 0,
      totalMinor: 0,
    };
    row.itemCount += 1;
    row.grossMinor += l.quantity * l.unitPriceMinor;
    row.discountMinor += l.discountMinor ?? 0;
    row.taxMinor += l.taxMinor ?? 0;
    row.totalMinor += l.totalMinor;
    byHead.set(head, row);
  }
  return BILL_HEADS.map((h) => byHead.get(h.head)).filter((r): r is HeadTotal => r !== undefined);
}

// Who pays what: the payer's (insurer, company, scheme) share, the deposit used, other payments,
// and what the patient still has to pay.
export function payableSummary(input: { totalMinor: number; payerShareMinor: number; creditedMinor: number; depositAppliedMinor: number; paidMinor: number }) {
  const patientShareMinor = Math.max(0, input.totalMinor - input.payerShareMinor - input.creditedMinor);
  return {
    totalMinor: input.totalMinor,
    payerShareMinor: input.payerShareMinor,
    creditedMinor: input.creditedMinor,
    patientShareMinor,
    depositAppliedMinor: input.depositAppliedMinor,
    otherPaidMinor: Math.max(0, input.paidMinor - input.depositAppliedMinor),
    patientPayableMinor: Math.max(0, patientShareMinor - input.paidMinor),
  };
}
