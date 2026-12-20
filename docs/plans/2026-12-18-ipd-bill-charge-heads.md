# IPD bill charge heads

Date: 19 Dec 2026. Brief: handover item 3 ("Charge heads brief", `2026-12-18-handover.md`).

## Research note and how reliable it is

Web search was not available in this session, and most insurer and IRDAI pages refused automated
fetches (403/404, or "File Not Found" on the IRDAI document viewer). The summary below therefore
comes from well-known public IRDAI material, recalled rather than re-read. **Check the circular
text before relying on any exact list item** (sources at the end).

## What the regulations and common practice say

1. **IRDAI standardisation of exclusions / non-payable items.** The IRDAI Guidelines on
   Standardization of Exclusions in Health Insurance Contracts (Sept 2019, ref.
   IRDAI/HLT/REG/CIR/177/09/2019) carry four lists of items insurers treat as not payable or as
   part of another head. Carried into the Master Circular on Health Insurance Business (29 May
   2024).
   - **List I: items not covered** (toiletries, baby food, attendant charges, admission kit,
     birth certificate, documentation, gloves bought by the patient, nebuliser kit for home use,
     ambulance collar, etc.). These are mostly "MISC" or "CONSUMABLE" lines that the payer
     refuses and the patient pays.
   - **List II: items that are part of room charges** (bed linen, attendant/nursing aids,
     housekeeping, TV, AC, lux soap, mineral water, etc.). The bill should show them inside ROOM,
     not as separate lines.
   - **List III: items that are part of procedure charges** (hair removal cream, surgical blades,
     disposables used in surgery, OT charges items like gowns and drapes, etc.). Belong inside
     the OT / SURGEON_FEE / PROCEDURE head.
   - **List IV: items that are part of the cost of treatment** (ADL charges, nursing charges in
     the ward, inhaler spacers, thermometer, etc.).
2. **Standard hospital bill / claim format.** The IRDAI health claim form Part B and the
   standard bill breakup that TPAs and the IRDAI cashless guidelines ask for list the bill under
   these heads: room / bed charges (with ICU separately), nursing, doctor (consultant) visit
   charges, surgeon and assistant surgeon fees, anaesthetist fees, OT charges, investigations
   (lab and radiology separately), medicines and drugs, consumables and disposables, implants
   (with sticker / invoice), blood and blood products, diet, physiotherapy, ambulance, and
   miscellaneous. Registration / admission charges are listed separately because insurers often
   treat them as non-payable.
3. **NABH.** The NABH hospital standards (5th ed., 2020: PRE chapter, "Patient Rights and
   Education") ask that patients get an itemised bill and an estimate of cost; they do not fix
   the heads, but accredited hospitals follow the insurer breakup above.
4. **Hospital examples** (common Indian private hospital IPD bills): Registration, Room rent,
   ICU, Nursing, Doctor visit, Surgeon / Assistant / Anaesthetist, OT, Procedure, Investigations
   (Lab, Radiology), Pharmacy, Injections and IV fluids (often grouped with pharmacy, shown
   separately by many tertiary hospitals), Consumables, Implants, Blood bank, Diet, Equipment
   (ventilator, monitor, syringe pump per day), Physiotherapy, Ambulance, Miscellaneous; then a
   summary with deposit received, insurer / TPA approved amount, and patient payable.

## What we built

- `SERVICE_CATEGORIES` (settings service master, `ServiceCategory` Prisma enum, OpenAPI
  `ServiceCategory` and `BillItemCategory`) grew additively: DOCTOR_VISIT, SURGEON_FEE,
  ANAESTHESIA, OT, ICU, PHARMACY, INJECTION_IV, CONSUMABLE, IMPLANT, BLOOD, DIET, EQUIPMENT,
  PHYSIOTHERAPY, AMBULANCE, REGISTRATION, MISC. The old seven are unchanged.
  **The enum needs a migration** (`npm run db:migrate -- --name service_category_heads`, then
  `db:deploy`); not run yet.
- Bill heads (`backend/src/modules/billing/bill-heads.ts`, exported from billing `index.ts`):
  one head per category, in print order. CONSULTATION + DOCTOR_VISIT print as "Doctor visits and
  consultation", LAB_TEST as "Laboratory", OTHER + MISC (and any unknown category) as
  "Miscellaneous".
- Charging paths:
  - Pharmacy ward indent: `wardBillCategory()` reads the medicine's form and category:
    injection / IV / vial / ampoule -> INJECTION_IV; consumable / surgical / syringe / gloves /
    dressing / catheter ... -> CONSUMABLE; else PHARMACY. Ward returns credit any of the three.
    Counter sales stay PHARMACY.
  - OT completion: IMPLANT items -> IMPLANT, CONSUMABLE items -> CONSUMABLE (was PROCEDURE).
  - Blood bank issue: BLOOD (was the service's own category).
  - Diet serving: DIET (via `addCharge`'s new optional `category`).
  - Not changed here: pantry (diet module, built by another agent; should pass
    `category: 'DIET'` to `changeRunningBill`), ambulance (another agent; should send
    AMBULANCE), lab (LAB_TEST), radiology (IMAGING), room (ROOM).
- API: `BillDetail` gains `heads` (BillHeadTotal[]) and `payable` (BillPayableSummary: total,
  payer share, credited, patient share, deposit used, other payments, patient payable).
  `IpdRunningBillDetail` gains the same two; for a draft, room charges so far count under Room,
  the payer share is estimated on the total so far, and the deposit that would be used counts as
  paid.
- Screens: an IPD bill's detail page shows lines under each head with a subtotal and a "Summary
  by head" card; the print shows lines by head with subtotals and a head-wise summary table; the
  IPD discharge panel shows the same summary (billing `BillHeadSummary`).

## Later

- Mark List I non-payable items in the service master so the payer share excludes them.
- Equipment per day (ventilator, monitor) and doctor visits per day as automatic running-bill
  lines.
- Done (20 Dec): accounts `incomeLedgerFor` maps INJECTION_IV to Pharmacy income, ICU to IPD
  income, and CONSUMABLE / IMPLANT / BLOOD / DIET to their own income ledgers (added to older
  charts automatically). EQUIPMENT, PHYSIOTHERAPY, AMBULANCE, REGISTRATION still go to OPD income.

## Sources (to verify; not fetched in this session)

- IRDAI, Guidelines on Standardization of Exclusions in Health Insurance Contracts, 27 Sep 2019,
  Annexure II lists I-IV: https://irdai.gov.in (Regulations > Circulars, Health, 2019).
- IRDAI, Master Circular on Health Insurance Business, 29 May 2024:
  https://irdai.gov.in (Circulars, 2024).
- IRDAI health claim form (Part A / Part B) and cashless guidelines: https://irdai.gov.in.
- NABH, Accreditation Standards for Hospitals, 5th ed. (2020), chapter PRE:
  https://nabh.co/hospital-accreditation/
