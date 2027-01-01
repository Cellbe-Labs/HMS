# Billing procedure

The standard way money is handled in the hospital, who does each step, and what the app enforces. It follows the roles and permissions in `backend/src/modules/auth/permissions.ts`. If a step here and the app disagree, the app is right: fix this page.

## Principles

1. **Who takes money cannot approve its exceptions.** Taking payments, giving refunds, approving discounts and cancelling bills are different permissions held by different people.
2. **Every rupee has a receipt.** Payments, deposits and refunds each get a numbered receipt. Nothing is edited afterwards; a mistake is corrected by a refund, a credit note or cancelling the bill.
3. **A draft bill is a working document.** Lines can change until the bill is finalised. A final bill never changes.
4. **Money waits as a deposit until the bill is final.** A running IPD bill cannot take a payment; what the patient hands over is recorded as a deposit and used on the bill at discharge.
5. **Every step is in the audit log** with who, when and the amount.

## Who does what

| Job | Role | Permission |
| --- | --- | --- |
| See bills, receipts, accounts, daily collection | Front desk, Billing, Accountant, Insurance desk | `billing.read` |
| Make and edit draft bills, finalise a bill without a discount | Front desk (OPD), Billing | `billing.bills.create` |
| Take a payment or a deposit | Front desk, Billing, Pharmacist (own sales) | `billing.payments.record` |
| Send an online payment link | Front desk, Billing | `billing.payment_links.manage` |
| Finalise a bill that has a discount, write off a balance | Management | `billing.discount.approve` |
| Give a refund (bill or deposit) | Billing, Admin | `billing.refunds.create` |
| Issue a credit note on a final bill | Billing, Admin | `billing.credit_notes.create` |
| Cancel a final bill (only once fully refunded) | Admin | `billing.bills.cancel` |
| Finalise an IPD bill and discharge | Admin | `ipd.discharge.clear` |
| Rate lists, corporates, packages | Admin | `billing.tariffs.manage`, `billing.corporates.manage`, `billing.packages.manage` |
| Post the day-end journal, vouchers | Accountant | `accounts.post`, `accounts.vouchers.manage` |

Front desk cannot refund or approve discounts. Billing cannot approve discounts or cancel bills. One person can hold several roles when a small hospital needs it, but then the checks above no longer separate people.

## Daily routine

### Opening a shift
- Log in with your own account. Never share a login: the shift report is per user.
- Count the opening cash float and note it on the handover sheet.

### OPD bill
1. Open the visit, bill the consultation and ordered services (`/billing`). A doctor's fee and ordered lab or imaging tests are added as lines.
2. Check the patient's name and MRN on the bill before finalising.
3. A discount needs a reason. Management finalises any bill with a discount.
4. Finalise: the bill gets its number and stops changing.
5. Take the payment on the bill (cash, card, UPI, bank transfer). Card and UPI need the slip or reference number. Over-payment is refused.
6. Hand the patient the printed receipt.

### Admitted patient (IPD)
1. **At admission:** ask for an advance. The suggested amount is half of the cost estimate. Enter it on the admit page; it is saved with the admission.
2. **During the stay:** the stay's bill has its bill number from the day of admission and shows as **Running**. Any money the family brings, on any day, is taken with **Record payment** on the admission's Bill tab or on the bill page itself. It is saved as a deposit, listed under the bill's receipts, and shows under "Deposit still held". Give the receipt each time.
3. **Charges** (room, medicines, tests, procedures) reach the running bill on their own. Nobody types them in twice.
4. **At discharge:** the doctor signs the discharge summary. Admin finalises the bill: room charges are added, the deposit is applied, and the balance is shown.
5. **Balance due:** take it as a payment on the final bill. If there is money left in the deposit, refund it.
6. Discharge is refused while money is due, unless a reason is recorded. That reason is kept in the audit log.

### Refunds
1. The billing desk gives the refund, never the person who took the payment.
2. A refund is for one bill, up to what was paid on it, or from the deposit up to its balance. Give a reason.
3. Refund by the same route the money came in where possible (card back to card).
4. A bill is cancelled only after it is fully refunded, by Admin.

### Closing a shift
1. Open **Shift cash** (`/frontdesk/shift-cash`). It lists what you took and paid out during the shift, by mode.
2. Count the cash drawer. It must equal opening float plus net cash on the report.
3. Print the report, sign it, and hand it with the cash to the accountant or cashier in charge.
4. Any difference is written on the report with the reason. Never top up from your own pocket or hide it in a later receipt.

### End of day (Accountant)
1. Check the daily collection against the signed shift reports.
2. Post the day-end summary (`/accounts/day-end`): one journal for the day's bills and collections.
3. Bank the cash and record the deposit slip number.

## Things staff must not do

- Take money and keep it without a receipt.
- Use someone else's login to approve a discount or refund.
- Change a final bill. Correct it with a refund, a credit note or by cancelling it.
- Refund in cash something that was paid by card, unless the reason is written on the refund.
- Leave a payment "to enter later".

## Known gaps, in order of value

0. **Daily charges are not automatic.** Nursing and doctor-visit charges are added by hand (Add a service on the bill). A nightly job that adds them from services marked "daily charge" needs a database change and has not been built.

These are not built yet. Each one is a small change once the rule is agreed.

1. **Shift close is not recorded.** The shift report is a printout. There is no "close shift" step that saves the counted cash, the difference and who received it.
2. **No refund limit.** Anyone with refund permission can refund any amount. Usual practice: up to a limit by the billing desk, above it needs Management.
3. **No cancel-a-payment step.** A payment taken on the wrong bill can only be refunded and re-taken.
4. **No discount limit by role.** Any discount needs Management, however small. A small allowed percentage for Billing would cut queues.
5. **Deposits are not chased.** Nothing tells the desk when a running bill is well above its deposit. A warning at 100% of the deposit would ask the family for more in time.
