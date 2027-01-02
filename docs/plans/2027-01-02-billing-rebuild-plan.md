# Billing: how it works today, and a plan to rebuild it in the standard way

Date: 2 Jan 2027. Status: a plan, for review. Nothing in the code has been changed or deleted.

## 1. How billing works today

- **Bill.** One table of bills with lines. A draft has no number; finalising gives it `BILL-26-27-000xx` and freezes it. A final bill is corrected only by refund or cancel.
- **Source.** Each bill has a source: OPD, IPD, PHARMACY, MANUAL. Each patient has one open bill at a time.
  - Not admitted: charges go on an open OPD draft (or a new one).
  - Admitted: charges go on the single running stay bill (source IPD), which is numbered at admission and finalised only at discharge.
- **Payments.** A payment row has a kind (PAYMENT, DEPOSIT, REFUND) and a mode (CASH, CARD, UPI, BANK_TRANSFER, ADVANCE). Money is taken only on a final bill.
- **Deposit.** Not tied to a bill or a stay. It is a balance on the patient: deposits in, minus deposit used (mode ADVANCE), minus refunds. At discharge, the system uses as much as is due.
- **Refund.** Request, then approval by a different person, then payout by someone with the refund permission.
- **Discount.** Needs a second person with the approve permission to finalise; whoever saved the discount cannot.
- **Discharge.** Blocked by: unsigned summary, open draft bills, unpaid balance (unless a reason is given).
- **Charges come from** OPD fee, lab, imaging, pharmacy, diet, ambulance, doctor rounds, nursing, ward indents. Room charges are counted from bed assignments at discharge.
- **Also built:** tariffs, packages, corporates and insurance share, payment links, credit notes, shift cash sign-off, approvals page, daily collections, reports.

## 2. What is wrong (from the audit)

| # | Problem | Effect |
|---|---|---|
| 1 | A deposit belongs to the patient, not to a stay. | Stay A's deposit can pay stay B or an OPD bill; receipts do not say which stay. |
| 2 | A deposit can be taken for a patient who is not admitted. | Cash is parked with no purpose. |
| 3 | A deposit left over at discharge is not surfaced. | It stays on the account; the refund takes three steps nobody prompts. |
| 4 | "New bill" for an admitted patient opens a full separate bill. | A separate draft blocks discharge. Staff do not know which bill to use. |
| 5 | Drafts for non-admitted patients pile up with no prompt. | Uncollected fees. |
| 6 | Numbering differs: stay bill numbered at creation, others at finalise. | A "Running" bill shows a bill number. |
| 7 | No Take deposit button on the stay screen. | Staff must leave the stay to take an advance. |
| 8 | Bill, invoice and receipt are not clearly separate in the screens. | Staff cannot tell what is owed vs what was paid. |

The live data was checked and is consistent (no overpaid bill, no final bill with a balance, no discharged stay with a non-final bill).

## 3. The standard model to build towards

### 3.1 Four documents, each with one job
1. **Charge (line).** A service done for a patient, at the price and tax of that day. Never edited after billing.
2. **Bill / invoice.** A numbered, frozen list of charges for one purpose: one OPD visit, one stay, one pharmacy sale.
3. **Receipt.** Money received, against one bill or as a deposit. Never edited.
4. **Credit note / refund.** The only ways to reduce a final bill or return money. Refunds need a second person.

### 3.2 Two kinds of account, never mixed
- **OPD / outpatient:** one bill per visit. Draft while being built, final when paid or credited. Payment is taken at the desk.
- **Inpatient:** one **stay account** per admission: running bill plus deposits of that stay. Everything ordered for the stay lands on it; nothing is paid per item. The bill is finalised once, at discharge.

### 3.3 Rules
- **R1. Deposits belong to a stay.** Taken only for an admitted patient (or a booked surgery, explicitly labelled "Advance for planned admission"), stored with the admission id, and shown on its receipt.
- **R2. A deposit can pay only its own stay's bill.** A leftover is refunded, never moved to another stay or bill.
- **R3. One open bill per purpose.** An admitted patient has exactly one stay bill. "New bill" for them defaults to "Add to stay bill"; a separate bill is available only behind "Bill something outside the stay".
- **R4. Lab, imaging, diet, medicine, ambulance, rounds for an admitted patient go on the stay bill automatically** (the code already does this). Walk-in orders for an admitted patient are refused (already so for lab).
- **R5. The stay bill is numbered when finalised**, like every other bill. While running it shows "Running stay bill", not a bill number.
- **R6. Discharge shows the whole account:** charges so far by head, deposit held, amount due, deposit left, with a one-click refund request for the leftover.
- **R7. Every reduction is a document:** discount (two people), credit note, refund (two people). All audited.
- **R8. Every screen says what state money is in:** Billed, Paid, Due, Deposit held, Refunded, in that order, in words as well as colour.

## 4. What to keep, change and remove

**Keep (already right):** bill and line tables and their version locking; two-person discount and refund; receipts; audit; tariffs, packages, corporates, payer share; payment links; shift cash; approvals page; charge posting from other modules (`addCharge`); discharge blocks; reports and collections.

**Change:**
- Add `admission_id` to deposit receipts; enforce R1 and R2 in `billing.service` (`recordPayment`, `takeDeposit`, `applyDeposit`, `depositBalance`).
- New bill page for an admitted patient: default to the stay bill (R3).
- Stay bill numbering (R5).
- Discharge screen: charges by head, deposit left and refund action (R6).
- Take deposit on the stay screen, hidden on the patient billing tab unless the patient is admitted (R1).

**Remove (after the changes above are live and checked):**
- The generic patient-level "Take deposit" button for a non-admitted patient.
- The deposit-as-patient-balance calculation (`depositBalance(patient)`), replaced by a per-stay balance.
- The ability to open a separate draft for an admitted patient without the explicit choice.
- Any unused screens found while doing this (to be listed in the first step, not removed blind).
- **Receipts as a separate thing.** The record of money received stays (shift cash, collections, refunds and the deposit balance are all worked out from it, and financial records are never hard-deleted). What goes is the separate "Receipts" menu page and the duplicate Receipts list on the patient tab. Payments are shown on the bill they belong to, and a deposit on its stay. One "Print receipt" button stays on each payment, because the patient needs proof of payment. Receipt numbers stay, as they are the reference on that print.

## 5. Build order

Each step is one pull request, built OpenAPI first, then backend, then `gen:api`, then frontend, as in the project rules.

1. **Deposits per stay** (R1, R2): migration adds `admission_id` to payments (generated by Prisma). Backend rules and tests. Screen: Take deposit on the stay screen; patient tab hides it unless admitted. Existing deposits: the two live ones (₹12,000 and ₹1,000) are both on patients with an open stay, so they can be attached to it by a one-off script with your OK.
2. **New bill for admitted patients** (R3, R4): default to the stay bill; separate bill behind an explicit choice.
3. **Discharge account view** (R6): charges by head, deposit held, due, deposit left, refund request button.
4. **Numbering and labels** (R5, R8): "Running stay bill" wording, number on finalise.
5. **Clean-up** (section 4, "Remove"): delete the superseded code and screens, with tests.
6. **Audit the parts not yet read:** insurance claims and payer share, credit notes, packages, GST, end-of-day posting to accounts.

## 6. Decisions needed from Karan

1. Should a deposit be allowed for a patient who is **not** admitted (for example before a planned surgery)? Recommended: yes, but only as "Advance for planned admission", attached to the admission when it happens.
2. Should a leftover deposit be **refunded automatically** at discharge (still through the two-person rule), or only offered as a button? Recommended: offered as a button, with discharge allowed either way.
3. Should the stay bill get its **number at admission** (as now) or at discharge (standard)? Recommended: at discharge.
4. Is "remove all things" meant as the step-5 clean-up above, or a full reset of the billing data and screens? A data reset would remove real bills and receipts, and financial records are never hard-deleted under the project rules, so I recommend the step-5 code clean-up only.
