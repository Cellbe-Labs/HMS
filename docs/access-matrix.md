# Access matrix: who should open what

Status: recommendation, 2 Jan 2027. Nothing here is applied. Changing a default bundle in
`backend/src/modules/auth/permissions.ts` needs an explicit OK and a `db:seed` on the shared
database (see "How to apply" at the end). Until then an admin can make every change below from
Settings > Roles.

Sources read: `permissions.ts` (catalog, `DEFAULT_ROLES`, `REVOKED_FROM_DEFAULT_ROLES`,
`ADDED_TO_DEFAULT_ROLES`), `database/seed.ts`, `reset-roles.ts`, every `*.routes.ts` access rule,
`frontend/shared/config/navigation.ts`, every `RequirePermission` under `frontend/app`, and
`features/auth/components/roles-page.tsx`.

Legend: **R** read, **W** create/edit, **A** approve or money-moving (sensitive), `-` none.
"Now" is the current bundle. "Should" is the recommendation.

## 1. Matrix by role and module

Each cell is now / should. Only cells where the two differ, or where the role has a real job in the
module, are filled; everything else is `-`.

| Module | Front desk | Doctor | Nurse | Billing | Pharmacist | Lab | Radiology (new) | Store | Management | HR | IT admin |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Patients | RW / RW | R+hist+vitals+docs / same | R+hist+vitals / same | R / R | R / R | R / R | -/R | - | - | - | - |
| Appointments, queue | RWA(session.manage) / RW | R+consult+own OPD / same | R / R | - | - | - | - | - | R / R | - | - |
| OPD notes and orders | list only (+bill) / list+bill | RW / RW | R / R | list+bill / list+bill | - | - | - | - | list / list | - | - |
| Billing: bills, payments | RW collect / RW collect | - | - | RW+refund+credit note+packages / RW+refund | RW (own sales) / same | - | - | - | R+discount approve / same | - | - |
| Billing: cancel final bill, write-off, tariffs | - | - | - | - / - (billing supervisor) | - | - | - | - | A discount only / same | - | - |
| Pharmacy sell/dispense | - | orders only | indent | - | RW / RW | - | - | - | reports | - | - |
| Pharmacy stock, PO, payments | - | - | - | - | RWA (all) / RW, no self-approve | - | - | - | reports | - | - |
| Lab | RW order, R results / RW order, R | order+R / same | R+collect / same | - | - | RWA (enter+verify+masters) / RW enter, A verify to supervisor | - | - | - | - | - |
| Imaging | order+R / order+R | order+R / same | R / R | - | - | RWA reports (wrong) / order only | RWA report / RWA | - | R / R | - | - |
| IPD, beds | admit, transfer, R notes / admit, R census | RW notes, meds, summary | RW notes, give meds | R, discharge clear / R running bill | - | - | - | - | R notes (over) / R census | - | - |
| Emergency | register+R / register | full | register+triage+notes | - | - | - | - | - | R / R | - | - |
| Inventory | - | - | indents | - | - | - | - | RWA (no PO approve) | R, PO approve | - | - |
| Accounts | - | - | - | - | - | - | - | - | R | - | - |
| Insurance | - | - | - | R | - | - | - | - | - | - | - |
| HR | self only | self only | self only | self only | self only | self only | self only | self only | R | RWA incl. payroll | self only |
| Staff, users, roles | R staff | R staff | R staff | R staff | - | - | - | - | R users, roles, audit | RW staff, create users | RW users (see gap G1) |
| Audit log | - | - | - | - | - | - | - | - | R / move to admin or compliance | - | R |
| Settings masters | R | R | R | R | R | R | R | R | R | R | R |
| System (status, backups) | - | - | - | - | - | - | - | - | - | - | RWA |

Other default roles and their fit (no change needed unless listed in section 3): accountant
(vouchers, day-end, pharmacy payments: right, money-heavy by design), insurance_desk, blood_bank,
dietitian, mortuary, cssd, housekeeping, biomedical, quality_manager, ambulance_dispatch,
crm (Patient relations). `admin` (System admin, locked, everything) and `hospital_admin`
(everything except `sysadmin.*`) are as intended.

## 2. Findings

Severity: H = breaks a flow or leaks PHI or money power, M = should fix, L = tidy.

### 2a. Over-granted

| # | Sev | Role | Permission | Why it is too much | Ref |
|---|---|---|---|---|---|
| O1 | H | lab | `radiology.reports.write`, `radiology.reports.verify`, `radiology.orders.create` | A lab technician can write and release imaging reports. There is no radiologist role at all | permissions.ts:565-568 |
| O2 | H | lab | `lab.results.enter` together with `lab.results.verify` | One person enters and releases a result (no second check). Also holds `lab.tests.manage`, `lab.packages.manage` (test master and pricing) | permissions.ts:558-564 |
| O3 | H | pharmacist | `pharmacy.purchase_orders.manage` + `.approve` + `pharmacy.payments.manage` | Raises, approves and pays a supplier order alone (no segregation of duties). Inventory already blocks approving your own PO; pharmacy does not split the roles | permissions.ts:529-532 |
| O4 | H | pharmacist | `pharmacy.settings.manage`, `pharmacy.pricing.manage`, `pharmacy.stores.manage`, `pharmacy.stock.count.approve` | Sets the discount cap, price lists, stores and approves their own stock count (stock correction). Also listed in `REVOKED_FROM_DEFAULT_ROLES.pharmacist`, so the bundle contradicts the revoke list (see M1) | permissions.ts:534-540 vs 285 |
| O5 | M | front_desk | `ipd.read` | Gives admission notes, medication charts and running bills (clinical content) to reception. Needed only for the admitted list and bed board | permissions.ts:472 |
| O6 | M | front_desk | `ipd.transfer` | Moving an admitted patient between beds is a ward action; reception admits but should not transfer | permissions.ts:474 |
| O7 | M | front_desk | `appointments.session.manage` | Start/pause/end any doctor's OPD. Acceptable in many hospitals; make it a conscious choice | permissions.ts:451 |
| O8 | M | front_desk | `emergency.read`, `lab.read`, `radiology.read` | Triage board, and lab/imaging results, not just the handover of printed reports. `lab.read` has no "status only" variant | permissions.ts:464-470 |
| O9 | M | billing | `billing.packages.manage` | A cashier edits fixed-price packages (pricing master). Tariffs and corporates are already not granted, so this is inconsistent | permissions.ts:496 |
| O10 | M | billing | `ipd.read` | Clinical notes to read a running bill. Verify what `ipd.discharge.clear` pages need before removing | permissions.ts:496 |
| O11 | M | management | `ipd.read`, `radiology.read`, `emergency.read`, `audit.read` | Management wants census and money, not notes and reports. `audit.read` lists who opened which patient | permissions.ts:654-672 |
| O12 | M | hr | `staff.manage` | Includes editing consultation fees (money). Split fees from profile | permissions.ts:690 |
| O13 | L | nurse | `emergency.mlc.read`, `diet.orders.manage`, `opd.read` | Broad reads; fine for an ER or ward nurse, too wide for an OPD nurse | permissions.ts:401 |
| O14 | L | quality_manager, ambulance_dispatch, crm | `patients.read` | Whole patient record for a role that needs a name and MRN | permissions.ts:484-711 |

### 2b. Under-granted (role cannot finish its core flow)

| # | Sev | Role | Problem | Ref |
|---|---|---|---|---|
| U1 | H | it_admin, hr | Have `users.reset_password` / `users.create`, but the API refuses to manage or give any role whose permissions the actor lacks (`TARGET_MORE_PRIVILEGED`, `PRIVILEGE_ESCALATION`). IT admin and HR hold few clinical permissions, so they can reset passwords or create logins for almost nobody. The bundle comment "HR gives a new staff member their login" is only true for roles HR already covers. Only `hospital_admin` can do it | access-guard.ts:14-33; users.service.ts:79,117,120 |
| U2 | H | (none) | No default role other than `hospital_admin` can cancel a final bill (`billing.bills.cancel`), approve bills with a discount beyond management, or make tariffs/corporates. A billing supervisor role is missing | permissions.ts:262-283 |
| U3 | H | (none) | No radiologist or pathologist role. Lab verify and imaging reports sit on the technician (O1, O2) | permissions.ts:550-574 |
| U4 | M | front_desk | Has `opd.visits.bill` but not `opd.read`. The visit page `/opd/visits/[id]` is `RequirePermission opd.read`, so billing from the detail page 403s; it works only from the list row. Verify in a browser | opd/visits/[id]/page.tsx |
| U5 | M | doctor | No `ipd.admit`: cannot admit from the consultation (admission is reception's job in this design; decide) | permissions.ts:318-372 |
| U6 | L | front_desk | Receipts page shows a Collection card that calls `GET /billing/collections`, which needs `reports.read` or `accounts.post`. Front desk has neither; the page guards the card with `usePermission` (receipts-page.tsx:90-91), so it is hidden, not broken | billing.routes.ts:24; receipts-page.tsx |

### 2c. Menu, page and API mismatches (broken or misleading UI)

| # | Sev | Where | Mismatch | Effect |
|---|---|---|---|---|
| M1 | H | permissions.ts:285 vs 533-540 | `REVOKED_FROM_DEFAULT_ROLES.pharmacist` removes `pharmacy.discount.apply`, `settings.manage`, `recall.manage`, `stock.count`, `stock.count.approve`, `transfers.manage`, `stores.manage`, `pricing.manage`, while `DEFAULT_ROLES.pharmacist` still lists them | A fresh database gives the pharmacist all of them (the revoke is skipped on create); an existing database loses them on every `db:seed`. Fresh and live databases differ, and `db:reset-roles` writes the bundle back |
| M2 | H | navigation.ts:337 | "Hospital profile" has no permission, so it shows to every role, including front desk. Page has no `RequirePermission` either; `GET /settings/hospital` is `'authenticated'`. The report of it hanging on the loading screen could not be reproduced by reading code (no gate, plain query), so check the network call separately | Menu item for someone who cannot edit it |
| M3 | H | navigation.ts:126-138 | "Desk home" is shown with `appointments.read` (doctors, nurses, management have it), but every `/frontdesk/*` summary API needs `frontdesk.enquiry.read`. Page allows either permission | Doctor opens Desk home; counts 403 |
| M4 | H | navigation.ts:296-333 | Menu groups Quality (`quality.incidents.report`), HR (`hr.attendance.self`), Staff and access (`staff.read`), Diagnostics (`lab.read`), Hospital setup (Hospital profile, Services via `billing.read`) appear for front desk because everyone holds those small permissions | The exact clutter the front-desk test reported |
| M5 | M | `/messages` page | Page needs `notifications.outbound.read`; there is no sidebar item for it at all (navigation.ts has no `/messages`) | Orphan page; front desk and CRM hold the permission but cannot find it |
| M6 | M | navigation.ts:338-341 vs pages | Departments, Taxes, ID formats: menu needs `settings.masters.manage`, page and API need only `settings.read`. Services: menu `billing.read`, page and API `settings.read`, edit `settings.masters.manage`. Tariffs, Corporates, Packages: menu `*.manage`, page `billing.read` | A reader can open the page by URL but not see it in the menu; the inverse (Services for cashiers) shows a read-only page. Pick one rule: menu = page permission |
| M7 | M | navigation.ts:187-191 | Bed reservations, Cleaning checks, Lab packages, Pharmacy purchase pages use read permissions for the menu, while the write buttons need separate permissions. Users see pages with disabled or 403 actions | Expected, but mention in the Roles preview |
| M8 | L | navigation.ts:130,281 | Two items point at `/crm` (Caller enquiries for `crm.enquiries.manage`, Enquiries for `crm.read`), same for `/crm/tasks`. A user with both sees two links to one page | Duplicate entries |
| M9 | L | permissions.ts:143 | `nursing.tasks.read` is filed under module `emergency` in the catalog, so the Roles page lists it under Emergency | Hard to find |

Patient, appointment, billing, lab, radiology, pharmacy, IPD and user routes were checked one by
one: each API permission matches its page gate apart from the items above. Write routes that take
two permissions (`POST /billing/payments`, `POST /billing/bills/:id/finalise`) check the second
inside the service, which the UI cannot preview (G5).

## 3. Recommended changes to the default bundles

Exact strings. "Remove" means delete from `DEFAULT_ROLES[...].permissions` and add to
`REVOKED_FROM_DEFAULT_ROLES[role]` so existing databases follow. "Add" means add to the bundle and
to `ADDED_TO_DEFAULT_ROLES[role]` (or create the role).

| Role | Remove | Add | Reason |
|---|---|---|---|
| front_desk | `ipd.transfer` | - | O6. Optional after checking page needs: `ipd.read` (O5), `emergency.read`, `appointments.session.manage` |
| front_desk | - | `opd.read` only if U4 is confirmed and the visit page cannot be split | U4 |
| pharmacist | `pharmacy.settings.manage`, `pharmacy.pricing.manage`, `pharmacy.stores.manage`, `pharmacy.stock.count.approve`, `pharmacy.purchase_orders.approve` | - | O3, O4 |
| pharmacist | remove `pharmacy.discount.apply`, `pharmacy.recall.manage`, `pharmacy.stock.count`, `pharmacy.transfers.manage` from `REVOKED_FROM_DEFAULT_ROLES.pharmacist` | keep them in the bundle | A pharmacist gives counter discounts, counts stock, recalls a batch and moves stock; these are daily work (fixes M1) |
| NEW `pharmacy_manager` | - | `settings.read`, `patients.read`, `pharmacy.read`, `pharmacy.reports.read`, `pharmacy.purchase_orders.approve`, `pharmacy.payments.manage`, `pharmacy.stock.count.approve`, `pharmacy.settings.manage`, `pharmacy.pricing.manage`, `pharmacy.stores.manage`, `pharmacy.discount.override`, `pharmacy.suppliers.manage`, `quality.incidents.report`, `hr.leave.apply`, `hr.attendance.self` | Approver and owner of pharmacy masters (O3, O4) |
| lab | `radiology.reports.write`, `radiology.reports.verify`, `radiology.orders.create`, `lab.results.verify`, `lab.tests.manage`, `lab.packages.manage` | - | O1, O2. Keeps enter, collect, orders, outsource |
| NEW `lab_supervisor` | - | `settings.read`, `patients.read`, `lab.read`, `lab.results.verify`, `lab.tests.manage`, `lab.packages.manage`, `lab.outsource.manage`, `quality.incidents.report`, `hr.leave.apply`, `hr.attendance.self` | Pathologist or lab in-charge (U3) |
| NEW `radiology` | - | `settings.read`, `patients.read`, `radiology.read`, `radiology.orders.create`, `radiology.reports.write`, `radiology.reports.verify`, `assets.report`, `quality.incidents.report`, `hr.leave.apply`, `hr.attendance.self` | Radiologist and imaging technologist (U3). Add `radiology.reports.verify` only to the radiologist if two roles are wanted |
| billing | `billing.packages.manage` | - | O9 |
| NEW `billing_supervisor` | - | everything in `billing`, plus `billing.discount.approve`, `billing.bills.cancel`, `billing.tariffs.manage`, `billing.corporates.manage`, `billing.packages.manage`, `reports.revenue` | U2 |
| management | `ipd.read`, `radiology.read`, `emergency.read` (after a census permission exists, G7) | - | O11. `audit.read`: decide between keeping for management, or moving to a compliance role |
| hr | - | - | Keep. Split fee editing out of `staff.manage` later (O12) |
| it_admin, hr | - | - | Not a bundle fix: change how role assignment is checked (G1) |
| doctor | - | `ipd.admit` (optional) | U5 |

Everything else stays. `hospital_admin` keeps all non-system permissions, including the dangerous
ones below, so it is the only role that can change roles.

## 4. Dangerous permissions

Show these with a warning in the Roles page and require a confirmation when granting them.
Group by what can go wrong.

- **Control of access**: `users.create`, `users.update`, `users.deactivate`, `users.reset_password`, `users.sessions.manage`, `roles.update`, `audit.read`.
- **Money out or changed**: `billing.refunds.create`, `billing.discount.approve` (also write-off), `billing.bills.cancel`, `billing.credit_notes.create`, `billing.payment_links.manage` (mark paid), `billing.payments.record` (cash in hand), `billing.tariffs.manage`, `billing.packages.manage`, `pharmacy.discount.override`, `pharmacy.sales.cancel`, `pharmacy.payments.manage`, `pharmacy.pricing.manage`, `accounts.vouchers.manage`, `accounts.post`, `hr.payroll.read`, `hr.payroll.manage`, `staff.manage` (fees).
- **Stock and approvals**: `pharmacy.stock.adjust`, `pharmacy.stock.count.approve`, `pharmacy.purchase_orders.approve`, `pharmacy.supplier_returns.manage`, `inventory.stock.adjust`, `inventory.po.approve`, `inventory.returns.manage`, `pharmacy.recall.manage`.
- **Clinical sign-off**: `lab.results.verify`, `radiology.reports.verify`, `ipd.medications.order`, `ipd.discharge.summary`, `ipd.discharge.clear`, `bloodbank.issue`, `bloodbank.crossmatch`, `mortuary.release`.
- **Sensitive data reads** (audited, so flag as "PHI"): `patients.read` (whole record), `patients.merge`, `patients.documents.delete`, `opd.read`, `ipd.read`, `emergency.mlc.read`, `emergency.mlc.manage`, `pharmacy.register.read`, `reports.dues`, `portal.feedback.read`, `nursing.read`, `icu.read`, `ot.read`.
- **Whole-system**: `settings.hospital.update`, `settings.masters.manage`, `sysadmin.*`.

## 5. Admin UI: what exists and what is missing

Exists (`features/auth/components/roles-page.tsx`, `user-form-dialog.tsx`, backend `roles.service.ts`):

- Roles list with each role's permissions as toggles, grouped by module, with search and "only granted".
- Save sends the full permission list with the role `version` (optimistic lock) and writes an audit row (`permissions_change`).
- Guard rails: `admin` is locked (`SYSTEM_ROLE_LOCKED`), you cannot edit a role you hold (`OWN_ROLE_LOCKED`), and you cannot grant what you lack (`PRIVILEGE_ESCALATION`).
- Assign roles (several per user) in the user form; the list of roles you may give is filtered to those you hold.

Cannot do today:

| # | Gap | Why it matters | Where |
|---|---|---|---|
| G1 | Role assignment is limited to roles whose permissions you already hold, so HR and IT admin cannot really create or reset clinical users | U1. Add a `roles.assign` permission with an explicit allowed-role list per assigner, or accept "Hospital admin only" and remove `users.create` from `hr` | access-guard.ts |
| G2 | No create, rename, clone or delete role. Only `PUT /roles/:id/permissions` exists | Admin cannot make "Radiology" or "Billing supervisor" without a developer | auth.routes.ts:39-41 |
| G3 | No "reset to default" or "compare with default". `db:reset-roles` is a CLI | Admin cannot undo a bad edit, and cannot see how far a role has drifted | reset-roles.ts |
| G4 | Seed overwrites UI edits: `REVOKED_FROM_DEFAULT_ROLES` re-removes and `ADDED_TO_DEFAULT_ROLES` re-adds on every `db:seed` (skipDuplicates) | An admin who deliberately gives front desk a revoked permission loses it on the next seed; same for an added one they removed. Need a per-role "customised by admin" flag that makes the seed skip | seed.ts:75-77 |
| G5 | No plain-language names. Permissions show `key` plus a developer-style description; module names come from a hard-coded `MODULE_NAMES` map | Admin cannot tell `pharmacy.stock.count.approve` from `pharmacy.stock.count`. Group by job ("Take payments", "Approve discounts") with a one-line effect and what screen it opens. Some checks are inside services (second permission on payments, finalise) and the catalog does not say so | roles-page.tsx:19 |
| G6 | No "what this role can open" preview. Navigation permission is only in `navigation.ts` | Show the menu the role would see (same `NAVIGATION` filter) and list pages that are read-only or have disabled buttons. This also catches M2-M8 | navigation.ts |
| G7 | No warnings on dangerous permissions (section 4) and no diff before save | Add a "Danger" badge, a confirm step ("Front desk will be able to give refunds"), and a summary of added/removed. Also warn when a role holds both sides of a pair (enter and verify results; raise and approve orders; cash collect and refund) | roles-page.tsx |
| G8 | No per-user overrides and no time-limited access (cover for leave) | Today an extra permission for one person needs a whole new role | auth schema |
| G9 | Only whole-record reads for clinical data: `ipd.read` and `patients.read` expose everything | Add narrower permissions: `ipd.census.read` (who is where), `staff.directory.read` (names, department, phone), so reception, management and dietitian can drop the clinical reads | catalog |
| G10 | Roles page shows no user count or list of people per role, and no link to who holds a dangerous permission | "Who can refund?" is the first question in an audit. The API already returns `activeUserCount`; add "who has this permission" | roles.service.ts:16 |
| G11 | Navigation shows small all-staff permissions as whole groups (Quality, HR, Staff and access) | Move "Report incident" and "My attendance" into the account menu; gate "Hospital profile" with `settings.hospital.update`; hide groups with only self-service items. Fixes M4 without changing any bundle | navigation.ts |

## 6. How to apply

1. Decide the list in section 3 and section 2c; reply with what you accept.
2. Code change in `permissions.ts` (bundles, `REVOKED_FROM_DEFAULT_ROLES`, `ADDED_TO_DEFAULT_ROLES`, new roles), navigation gates (M2, M3, M5, M6, G11), then `npm run db:seed` on the shared database. New roles are created by the seed; existing roles only get additions and revokes. `db:reset-roles` would undo every admin edit and is not recommended for a live hospital.
3. Meanwhile an admin can do every row in section 3 by hand from Settings > Roles, except creating the new roles (G2).
