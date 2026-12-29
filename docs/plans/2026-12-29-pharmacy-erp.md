# Pharmacy ERP, steps 1 to 8 (2026-12-29)

Approved by Karan; built one step after another. Tick items as they are done.

## Step 1: foundation (done)
- [x] Split pharmacy.service.ts into per-area files (catalog, purchases, adjustments, sales, returns, indents, register) plus pharmacy.shared.ts; `pharmacyService` is unchanged for other modules
- [x] Hospital drug licence number (settings profile, invoice header); supplier drug licence number (inventory), shown on pharmacy purchases
- [x] Pharmacist name and registration number stored on each sale and printed
- [x] CGST and SGST per line and in totals, computed on the server
- [x] First-expiry-first-out at counter sale and OPD dispense; `batchOverrideReason` when another batch is chosen
- [x] Cancel a completed sale (`pharmacy.sales.cancel`): restock, register rows, draft bill cancelled
- [ ] Migration generated once for the whole wave (lead, at the end)

## Step 2: counter billing and prints
- [ ] Not started

## Step 3: medicine master and pricing
- [x] Built, see the Step 3 tick list at the end

## Step 4: procurement
- [ ] Not started

## Step 5: stock control
- [ ] Not started

## Step 6: clinical safety
- [x] Built, see the Step 6 tick list at the end

## Step 7: reports
- [ ] Not started

## Step 8: accounts
- [ ] Not started

## Step 7 tick list (reports)
- [x] Backend: `GET /pharmacy/reports/:report` (table with columns, totals, notes) and `/export` (CSV), permission `pharmacy.reports.read`, aggregated in SQL
- [x] Stock valuation (medicine, batch), fast, slow and dead stock, ABC and VED, expiry list, stock statement, price list
- [x] Sales register, purchase register (GRN totals only; input GST needs step 4), margin, doctor-wise sales, patient statement
- [x] HSN-wise GST, GSTR-1 and GSTR-3B data sheets (sales only; purchase side marked needs step 4)
- [x] Schedule H, H1, X and NDPS report, day-end by cashier (no payment-mode split: sales store none)
- [x] Frontend: /pharmacy/reports hub, /pharmacy/reports/[report] table, /pharmacy/reports/[report]/print, sidebar entry
- [x] `vedClass` (V, E, D) added to the medicine table; not yet editable in the medicine form (step 3 owns that)
- [ ] Lead: migration, `npm run gen:api`, tests, typecheck, lint

## Step 5: stock control

- [x] Batch status ACTIVE / QUARANTINED / RECALLED; `assertBatchSellable` (pharmacy.stockguard.ts) called in sale/dispense batch picking and transfers; auto-pick query only returns ACTIVE batches
- [x] Hold, release and recall (recall record, trace of sales with patient/qty/returns, supplier notice print, patient contact list print, audited)
- [x] Physical stock count: DRAFT, COUNTING, SUBMITTED, APPROVED; count sheet print; variance at cost; approval posts COUNT adjustments, movements and register rows
- [x] Multiple stores (PharmacyStore, nullable batch.storeId = main store) and store screen
- [x] Stock transfers: request, issue (in transit), receive, cancel; TRANSFER movements; transfer note print
- [x] Near expiry: window per category, markdown percent on batch, bulk write-off of expired stock with witness for scheduled drugs, PharmacyNearExpiry event once per batch per day
- [x] Store awareness: GRN takes `storeId` (default main store); sale and dispense take `storeId` (`main` or a store id) and only pick batches of that store (BATCH_NOT_IN_STORE otherwise); `GET /pharmacy/batches?storeId=`; frontend store pickers show only when the branch has more than the main store. No store chosen: behaviour unchanged.
- [x] Near-expiry notification: `PHARMACY_NEAR_EXPIRY` to everyone with pharmacy.dispense, one per scan run (event carries runBatchCount; skipIfUnread folds the rest)
- [ ] Not done: the sale flow does not apply markdownPercent yet (step 3 owner)
- [ ] Lead: run db:migrate (new models and enums, batch columns), db:seed, gen:api, lint, typecheck, tests

## Step 8: accounts and insurance posting

- [x] Per-document posting: new table `accounts_posting` (one row per source document, unique on refType + refId) and voucher source `DOCUMENT`. Posting is idempotent; reversing a voucher deletes its postings so the documents become pending again.
- [x] Documents posted per document: walk-in counter sales (receipt), counter returns (payment), medicines received (input GST + purchases against suppliers payable), supplier credits, stock written off (stock loss ledger), supplier payments (payables against cash or bank, via the `PharmacySupplierPaymentMade` event).
- [x] New system ledgers `GST_INPUT` (GST-IN) and `STOCK_LOSS` (STOCK-LOSS), added to existing branches by the chart's idempotent `ensureChart`.
- [x] Day-end skips documents already posted per document and records the ones it includes; it now also splits input GST and stock loss out of pharmacy purchases.
- [x] Pharmacy posting status page (/accounts/pharmacy): posted vs pending, "Post pending" (accounts.post), up to 300 documents a call.
- [x] Patient sales that live on a bill are not posted by pharmacy (billing posts them); only documents with no bill are.
- [x] Insurance/TPA: a sale or dispense can carry `payer` (tariff, reason, pre-authorisation). Billing's `createSaleBill` sets the bill's tariff, payer and payer share; the sale detail returns `payer` (covered vs patient share, pre-auth number) and the invoice prints it. New-sale form has a "Bill the patient's insurer, TPA or company" checkbox.
- Limits: the payer share is the tariff's percentage of the whole bill (medicine prices stay at MRP, no per-item exclusions or co-pay caps). The pre-authorisation number is stored in the bill note, not a column, and its approved amount is not checked or drawn down. The dispense-from-prescription screen has no payer toggle yet (the API supports it). Counter-sale returns tax is the sale's average GST share. Stock write-offs use batch cost; stock counts and adjustments that add stock are not posted.
- Dependency on step 4: supplier payments and GRN tax. The posting-document reader reads `tax_minor` on `pharmacy_purchase` when step 4 adds it (0 until then).

## Step 4: procurement (built, not yet type-checked or tested)

- [x] Purchase orders: draft, approve (`pharmacy.purchase_orders.approve`), sent, partly received, closed, cancelled; print view
- [x] Goods received note: link to a PO, per-line GST, discount, free units, freight, invoice total mismatch check, header correction, reversal while stock is unused, print GRN
- [x] Supplier view in pharmacy: GSTIN, drug licence, credit days (saved through inventory's supplier service), purchases per supplier
- [x] Purchase return and debit note against a GRN (`purchase_id` on the supplier return, debit note numbered on send, printable)
- [x] Supplier payments (cash, bank, UPI, cheque), outstanding with 0-30 / 31-60 / 61-90 / 90+ ageing, statement print; publishes `PharmacySupplierPaymentMade` for accounts
- [x] Reorder suggestions: medicine minimum (existing reorder level), maximum and lead time; list; ticked lines become a draft PO
- [ ] To run by the lead: `npm run db:migrate -- --name pharmacy_procurement`, `npm run db:seed`, typecheck, lint, tests

## Step 6 tick list (clinical safety)
- [x] Backend: PharmacyInteraction table (editable, generic pair stored lower-case and sorted), seeded with a clearly labelled starter list (`seedStarterInteractions` in seed.ts, "reviewed by a pharmacist before use")
- [x] Interaction management API and screen /pharmacy/interactions (add, edit severity and message, switch off; permission pharmacy.medicines.manage to change)
- [x] Optional dose and age limits per medicine (max daily dose, minimum age, pregnancy category) in their own table PharmacyMedicineSafety, edited on the same screen
- [x] Checks at counter sale and prescription dispense: interaction, duplicate therapy (same generic), daily dose from the prescription line, age, pregnancy category D or X for women 12 to 50, against the basket, the last 14 days of OPD prescriptions and the last 14 days of sales
- [x] MAJOR and CONTRAINDICATED block with 422 SAFETY_WARNING until safetyOverrideReason is given; the override is audited (pharmacy_safety_override)
- [x] POST /pharmacy/safety-check (read-only) drives a live panel in the sale and dispense forms
- [x] Counselling per line (how to take, with food, warnings) saved with the sale; GET /pharmacy/sales/:id/counselling is what step 2's label print reads
- [x] Outside prescriptions: record, image upload checked by content, never deletable or replaceable, retainUntil two years, link to a sale (externalPrescriptionId), refills allowed and used, list and search screen /pharmacy/external-prescriptions
- [x] Partial dispense: prescribedQuantity on a dispense line keeps the balance as a pending item; later fills close it; worklist tab Balances to give; close with a reason
- [x] OPD hand-over: OpdVisitCompleted now carries medicineCount; pharmacy records an arrival and notifies pharmacists (PHARMACY_RX_READY); the worklist polls a summary (CACHE.live) and shows a waiting badge
- [ ] Refill tracking on OPD prescription items: OPD data has no refills field, so refills live on outside prescriptions only
- [ ] Lead: migration, db:seed, tests (safety rules are pure functions in pharmacy.safety.rules.ts), typecheck, lint, openapi route test

## Step 2 tick list (counter billing and prints)
- [x] Discounts per line and on the whole sale (percent or amount) with a reason; taken off before GST, integer paise, shared over lines by value (`pharmacy.pricing.ts`); stored on sale and lines; audited
- [x] Discount cap in `PharmacySetting` (`pharmacy.settings.manage`, page `/pharmacy/settings`); `pharmacy.discount.apply` to give one, `pharmacy.discount.override` above the cap
- [x] Payment modes (cash, UPI, card, cheque), split payment, cash tendered and change on walk-in sales (`PharmacySalePayment`); rounded to the rupee with a round-off line; patient sales stay on their bill (`PAYMENT_ON_BILL`)
- [x] Credit: a patient sale already goes to a draft bill (and to a payer through the existing `payer` option)
- [x] Corporate credit sale: walk-in sale with `credit` { clientName, dueDate, reference }, no payment at the counter; invoice and receipt show it as credit; sale detail carries `credit` with paid and outstanding; `POST /pharmacy/sales/{id}/settle-credit` (version, payments up to outstanding); not posted by accounts until paid in full is a later step (credit sales are left out of the counter-sale posting)
- [x] OPD refill: `refillOfSaleId` on dispense (same prescription and patient, Schedule X and NDPS refused, all safety and stock checks run again); `lastSale` on the prescription; Refill button on a dispensed worklist row pre-fills the form
- [x] Hold and resume on the dispense screen (held sale draft carries `visitId`; listed apart from walk-in holds)
- [x] Insurance toggle on the dispense screen (shared `PayerToggle`)
- [x] Hold and resume: `PharmacyHeldSale`, per user, 24 hours, listed on the sale screen
- [x] Keyboard-first counter: autofocus scan box, focus back after add, repeat scan adds one, F2/F4/F8/F9/Esc, compact rows, sticky totals bar, beep toggle in localStorage
- [x] Substitutes when no stock in date (one click), total stock and batch list with expiry per line
- [x] Invoice: prescriber, patient phone and address, MRP, discount, payments, change, cashier, amount in words, QR, terms, round-off
- [x] Prints: 80 mm receipt, dispense slip, medicine labels (50 x 25 mm), credit note, indent issue and return slips; `PrintLayout` has a `paper` prop (`a4`, `thermal`, `label`)
- [x] Dispense and counter sale go on to the invoice with a print prompt; return goes on to its credit note
- [x] Tests for discount cap, payment settling, held sales, credit and refill rules
- [ ] Not done: patient lookup by phone in the sale screen uses the existing patient picker; credit clients are typed in, not a client master; credit receipts are not posted to accounts yet

## Step 3 tick list (medicine master and pricing), stopped part-way
- [x] Prisma: drug master columns on `PharmacyMedicine` (manufacturer, brand, composition, units per pack, pack label, barcode unique per hospital, rack, storage condition, drug class, formulary flag), enums, `PharmacyPriceChange`, `PharmacyPriceList`, `PharmacyPriceListItem`, `PharmacyScheme`, settings columns (`priceSource`, `mrpIncludesGst`, `marginFloorPercent`), sale line columns (`priceSource`, `markdownPercent`, `isScheme`, `schemeLabel`), sale `priceListId`/`priceListName`
- [x] Permission `pharmacy.pricing.manage` (pharmacist bundle, ADDED to existing roles list not needed: new to catalog)
- [x] `pharmacy.pricing.ts`: `backOutGst`, `unitPriceFor` (source, price list, markdown), `freeUnits`, `marginPercent`, GST-inclusive exact line total in `priceSale`; tests in `pharmacy.pricing.test.ts`
- [x] Zod: drug master fields on create and update, medicine list filters, `priceSource`/`mrpIncludesGst`/`marginFloorPercent` on settings body, `priceListId` on sale body, `batchId` batch filter
- [x] Backend done (typecheck and all tests pass): master fields in list/detail/create/update and the new list filters; duplicate-barcode 409; `GET /pharmacy/barcode/:code` (medicine barcode, else batch number); price history rows (price, GST, HSN with `changeReason`) and `GET /pharmacy/medicines/:id/price-history`; counter settings `priceSource`/`mrpIncludesGst`/`marginFloorPercent` (changing them also needs `pharmacy.pricing.manage`); price lists + items and schemes CRUD; `sellLines` uses `unitPriceFor` (source, list, markdown), free scheme lines (`isScheme`/`schemeLabel`, counter sales and dispense only, not ward indents), `priceListId`/`priceListName` on the sale, margin floor (`MARGIN_BELOW_FLOOR`, needs `marginOverrideReason` on the sale or dispense body); CSV import (`POST /pharmacy/medicine-import`, `dryRun`, per-row result) and template; `GET /pharmacy/batches/:id/label`; all documented in openapi.yaml; unit tests
- [x] Frontend: `gen:api`; medicine form (master fields, barcode error on the field, formulary, change reason when price/GST/HSN changes, lazy price history); sale scan via `GET /pharmacy/barcode/:code` with the old batch search as fallback; price lists (`/pharmacy/price-lists`, `/[id]` items) and schemes (`/pharmacy/schemes`) screens, sidebar entries; counter settings (price source, MRP incl. GST, margin floor, locked without `pharmacy.pricing.manage`); CSV import (`/pharmacy/medicines/import`, dry run first); Code 128 label (`/pharmacy/batches/[id]/label`, linked from the batches list); sale screen price list picker and margin-floor reason; invoice shows price list, scheme and markdown tags
- [ ] Left: the dispense screen does not yet send `priceListId`/`marginOverrideReason` (types are ready; another change owns that screen); label link from the GRN detail (lines carry no batch id); lead: lint, typecheck, tests
