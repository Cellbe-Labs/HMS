# Front desk and patient record: fill the gaps
Status: DRAFT (awaiting user review) | Mode: UI/UX + new feature (gap analysis) | Date: 2026-12-10 | Confidence: Med

## 1. Summary
- Front desk today = two screens (Enquiry desk, Visitor passes). The reception staff's real daily work (today's appointments, check-ins, registering, billing the OPD visit, admitting) is spread over six other modules with no one place to start.
- The patient record stores identity, contact, ID proof, category/insurance, ABHA, medical history. It has no fields for marital status, occupation, religion, nationality, language, guardian/relative, referral source, or a staff alert/note.
- Patient list filters on category only; the profile has no "next actions" (book appointment, bill, admit).
- Proposal: (A) a Front desk home page that reuses existing endpoints, (B) the missing patient fields in one migration, (C) list filters and profile quick actions, (D) print slips. Small, additive, no new module.
- Needs your answers on section 3 (which fields, which slips) before building.

## 2. Context and current state (verified by reading files)
**Front desk module**
- Backend routes: summary, beds, doctors, patient-location, visitor passes (list, issue, get, check-in, check-out, cancel) only: `backend/src/modules/frontdesk/frontdesk.routes.ts:9-19`. One table: `FrontdeskVisitorPass` (`backend/src/database/schema/frontdesk.prisma:26`).
- Frontend: `enquiry-page.tsx` (3 stat cards, patient location lookup, beds by ward, doctors today), visitor passes list and print.
- Sidebar group "Front desk" has just those two links: `frontend/shared/config/navigation.ts:127-128`.
- Home page (`app/(dashboard)/dashboard/page.tsx`) is the same for every role: Find patient / Register patient buttons, patient, staff, stock and user counts, recent patients. Nothing role-specific for reception.
- The Front desk role already holds permissions for patients, appointments, billing create and payments, lab and radiology orders, ipd admit, emergency register, ambulance, crm, housekeeping, portal links: `backend/src/modules/auth/permissions.ts:351-400`. The data and endpoints exist; the screens to tie them together do not.

**Patient record**
- Fields on `Patient` (`backend/src/database/schema/patients.prisma:58-120`): name parts, gender, DOB (estimated flag), phone, alternate phone, email, address (2 lines, city, state, PIN), ID proof (encrypted), one emergency contact, blood group, allergies, category + card number + corporate name, ABHA, photo, insurance (insurer, policy, valid until), merge and deceased state.
- Grep for marital, occupation, religion, nationality, language, father/spouse, referral, tag, alert in that schema: only a consent `language` and a consent type `GUARDIAN` match. So these are **absent** (High confidence).
- Profile tabs: Overview, Vitals, Documents, Consents, extra tabs from other features, Timeline (`patient-profile-page.tsx:116-126`). Header actions: Print card, Print wristband only (`:101-106`).
- Patient list columns: MRN, patient, sex and age, phone, category, city, registered. Only filter: category (`patients-page.tsx:26-27`, `:102`).
- Family/guardian linking is marked Later in `docs/features.md:82`.

## 3. Requirements
### Front desk (FR-F)
- FR-F1 Front desk home (`/frontdesk`): today's numbers (booked, checked in, waiting, seen, no-show), a "needs action" list (booked but not checked in, completed visits not billed), quick buttons (Register, Book, Walk-in, Find patient, Admit, Visitor pass).
- FR-F2 Appointment/token slip to print after booking or check-in (patient, doctor, room, token, date and time).
- FR-F3 Registration slip or receipt (MRN, name, date) and optional registration fee as a bill line. *Needs your decision (Q2).*
- FR-F4 Enquiry log: record a phone or walk-in enquiry (who asked, about what, outcome). *Optional (Q3).*
- FR-F5 Sidebar group "Front desk" lists the desk's daily screens (Register, Book, Queue, Passes) so reception does not hunt across groups.

### Patient (FR-P)
- FR-P1 New optional fields: marital status, occupation, religion, nationality, preferred language, father/spouse/guardian name and phone, referred by (self, doctor, hospital, camp, other + text), second emergency contact. *Which ones: Q1.*
- FR-P2 Staff note / alert on the record (for example "needs wheelchair", "hearing impaired"), shown on the banner. Separate from clinical allergies.
- FR-P3 Patient list filters: gender, registered date range, city, blood group; export stays as is.
- FR-P4 Profile quick actions: Book appointment, Admit, Create bill (each only if the role has the permission), next to Print card.
- FR-P5 Show the patient's upcoming and past appointments on the profile (the tab component already exists: `appointments/components/patient-appointments-tab.tsx`; check it is wired).

### Non-goals
Family tree/guardian linking (stays Later), patient self-booking, queue SMS redesign, new roles, multi-branch.

### Assumptions
- A1 All new patient fields are optional, so old records and the quick emergency registration keep working.
- A2 India-first wording (religion, nationality, language) as the rest of the app.
- A3 No new Postgres schema: fields go on `patients.Patient`; the enquiry log (if chosen) goes in `frontdesk`.

### Open questions (recommended default in bold)
1. Which patient fields do you really want? **All in FR-P1 except religion** (religion is sensitive and rarely needed).
2. Registration fee at the desk? **Not now**; print a registration slip only.
3. Enquiry log? **Skip for now**; the Enquiry desk already answers "where is the patient".
4. Staff alert visibility: **on banner for all staff who can read patients**.
5. Does reception also admit patients (IPD) from the front desk home? **Yes, a button; the admit screen exists at `/ipd`.**

### Multi-specialty hospital: what the front desk must cover (added 2026-12-10)
A multi-specialty hospital has many departments, many doctors, corporate and insurance patients, and heavy walk-in and referral traffic. A good front desk handles **ten jobs**. Status below was checked against the code (module lists in `backend/src/modules`, `docs/features.md`, route folders under `frontend/app/(dashboard)`).

| # | Front desk job | Today | Gap to close |
|---|---|---|---|
| 1 | Register and find patients (duplicates, photo, ID, category) | Built (`patients`) | Missing demographics fields (FR-P1), staff alert (FR-P2) |
| 2 | Appointments by department and doctor, walk-in tokens, check-in | Built (`appointments`); queue board filters by doctor/department (`appointments.schemas.ts:81`) | One-page desk view (FR-F1); **token slip** (FR-F2); **waiting list** for a full doctor (none found) |
| 3 | Direct the patient: which department, room, floor | Room shown on enquiry (`enquiry-page.tsx`) | **Department directory** (floor, wing, timings, phone) for reception to answer "where is ENT?" (FR-F6) |
| 4 | OPD billing and cash at the desk | Billing exists, front desk may create bills and take payments (`permissions.ts` front_desk role) | **Shift cash close**: desk totals by payment mode for one shift (FR-F7). Day-end exists only in `accounts` |
| 5 | Admission and deposit; bed reservation for planned admission | Admit built (`ipd`); bed status can be RESERVED (`beds.service.ts:193`); planned-admission reservation is "Later" (`features.md:156`) | **Admission estimate** for the family and **bed reservation with date** (FR-F8) |
| 6 | Insurance, TPA and corporate patients | `insurance` (policies, pre-auth, claims) and `billing/corporates` exist | Desk shortcut: **check the card and policy validity at registration**, start a pre-auth from the patient page (FR-F9) |
| 7 | Referrals and enquiries | `crm` has enquiries, referral sources, complaints, follow-ups | Link from desk home; **record referral source at registration** (FR-P1 "referred by") |
| 8 | Visitors, attendants, security | Built (visitor passes) | Nothing for now |
| 9 | Documents asked at the desk: medical records copy, certificates | None found | **Records request and certificate desk** (copy of report, medical certificate, fitness) with who/when/fee (FR-F10) - *optional (Q6)* |
| 10 | Complaints, feedback, lost and found | Complaints in `crm`; feedback is "Later" (`features.md:292`); lost and found absent | Quick **complaint entry** button from desk home (reuse `crm`); skip lost and found |

New requirements from the table:
- FR-F6 Department directory page (floor, wing, OPD timings, phone), editable under settings, read by the desk. Small table in `settings` (departments already exist there).
- FR-F7 Shift cash summary for the logged-in desk user: receipts by cash/UPI/card for a chosen shift, printable. Read-only over existing billing payments; no new money logic.
- FR-F8 Admission estimate (printable): ward type, expected stay, room tariff plus a deposit suggestion, from existing tariffs. Bed reservation for a planned date using the existing RESERVED status plus a date and patient.
- FR-F9 Patient page shows card and policy validity with a warning when expired, and a "Start pre-auth" button for roles with insurance permission.
- FR-F10 Records and certificate request log (type, patient, requested by, status, fee, handed over date). *Only if you answer yes to Q6.*
- FR-F11 Waiting list per doctor and day: when all slots are full, the desk adds the patient and is told when a slot frees (cancellation). *Optional (Q7).*

Extra open questions
6. **Records and certificates desk?** **Skip for now** (can add later; no other module depends on it).
7. **Waiting list for full doctors?** **Skip for now**; staff can book the next day.
8. Is the front desk **one counter or several** (OPD desk, IPD admission desk, cash counter)? **One role now.** Splitting into separate roles later is a permissions change only.

Build priority (my recommendation): **P1** FR-F1 desk home, FR-F2 slip, FR-P1/P2 patient fields, FR-F6 directory. **P2** FR-F7 shift cash, FR-F8 estimate and reservation, FR-F9 policy check. **P3** FR-F10, FR-F11, feedback.

## 4. Analysis
Most "missing" front desk items are already built but unreachable from one place. That is a navigation and summary problem (cheap, no migration). The patient gaps are real data gaps (one migration). Doing the home page first gives visible value without schema risk.

## 5. Alternatives considered
| Option | For | Against | Verdict |
|---|---|---|---|
| A. New reception module with its own tables for everything | Clean ownership | Duplicates appointments, billing, patients data; breaks "each module owns its tables" | Rejected |
| **B. Front desk home composes existing features' hooks via `index.ts`; add only what is truly missing** | Small, no duplication, follows CLAUDE.md composition rule | Page imports several features (must go through each `index.ts`, no cycles) | **Chosen** |
| C. Free-form "extra fields" JSON on patient | No migration per field | No validation, no search, hard to report on | Rejected |
| D. Add patient fields as real columns | Validated, searchable, matches current style | One migration | **Chosen for FR-P1** |

## 6. Proposed design
- **Front desk home**: `frontend/features/frontdesk/components/frontdesk-home-page.tsx`, route `app/(dashboard)/frontdesk/page.tsx` (the Enquiry desk moves to `/frontdesk/enquiry`, old address kept with a redirect). Uses `useAppointments` (today), `useFrontdeskSummary`, and a "to bill" count from opd (`opd.visits.bill` permission). Cross-feature reads only through each feature's `index.ts`; if an export is missing, add it there.
- **Slips**: print pages like the existing prints (`app/(dashboard)/opd/visits/[id]/print`): `appointments/[id]/slip` and `patients/[id]/registration-slip`.
- **Patient fields**: columns on `Patient` (all nullable; enums for marital status; short text for the rest); Zod in `patients.schemas.ts` and `patient-schemas.ts`; form in `patient-details-fields.tsx`; show in `overview-tab.tsx`; `openapi.yaml` first, then `npm run gen:api`.
- **Alert**: `staffNote` text (max 200) on the patient, shown in `PatientBanner` as a neutral-tone strip (not red; red is reserved for patient harm).
- **List filters**: extend `searchPatientsQuery` (`patients.schemas.ts:174`) and the repository query; add selects to `patients-page.tsx`.
- Migration: `npm run db:migrate -- --name patient_demographics` (create-only, reviewed), then `npm run db:deploy`. Never hand-written (decision 0024).

## 7. Task breakdown
### T-1 Front desk home page (read-only)  [size: M] [depends on: none] [parallel-safe: yes] [owns files: features/frontdesk/**, app/(dashboard)/frontdesk/**]
- Goal: reception opens one page showing today's counts and quick actions.
- Steps: move current enquiry page to `/frontdesk/enquiry`; new home with StatCards (booked, waiting, in consultation, seen, no-show), "needs action" lists, quick action buttons filtered by permission; update `navigation.ts`.
- Tests: component test with `renderWithApp`, API spied; buttons hidden without permission.
- Verify: `cd frontend && npx tsc --noEmit && npm test -- frontdesk` (paste output).
- Done when: Front desk login lands on useful counts; Enquiry desk still reachable.

### T-2 Appointment token slip print  [size: S] [depends on: none] [parallel-safe: yes] [owns files: features/appointments/components/slip-*, app/(dashboard)/appointments/[id]/slip/**]
- Steps: print page like `opd/visits/[id]/print`; "Print slip" action after booking and in the appointments table.
- Verify: `npx tsc --noEmit && npm test -- appointments`.

### T-3 Patient demographics: schema, API, contract  [size: M] [depends on: Q1 answered] [parallel-safe: no] [owns files: backend patients module + schema, openapi.yaml]
- Steps: `openapi.yaml` first; add columns to `patients.prisma`; `npm run db:migrate -- --name patient_demographics`; review SQL; `npm run db:deploy`; Zod, service (audit changes via `diffChanges`), repository.
- Tests: service tests for create/update with and without the new fields.
- Verify: `cd backend && npm run typecheck && npm test -- patients && npm run db:check` (needs shadow DB).
- Done when: old payloads still valid; new fields saved and audited.

### T-4 Patient demographics: form and profile  [size: M] [depends on: T-3] [owns files: features/patients/**]
- Steps: `npm run gen:api`; fields in register and edit forms, Overview card "Personal details", contract-check updated.
- Verify: `cd frontend && npm run gen:api && npx tsc --noEmit && npm test -- patients`.

### T-5 Staff alert on banner  [size: S] [depends on: T-3] [owns: patient-banner, patient-header]
- Verify: component test shows the note; absent when empty.

### T-6 Patient list filters  [size: S] [depends on: T-3] [owns: patients.schemas search query, patients-page.tsx]
- Verify: backend service test for each filter; frontend page test.

### T-7 Profile quick actions and appointments tab check  [size: S] [depends on: T-1] [owns: patient-profile-page.tsx and the app page that passes extra tabs]
- Verify: tests per permission; manual check section 2 of `docs/manual-test-workflow.md`.

### T-9 Department directory (FR-F6)  [size: M] [depends on: none] [parallel-safe: no, touches settings schema] [owns files: settings department schema and screen, frontdesk directory page]
- Steps: `openapi.yaml` first; add nullable floor, wing, timings, phone to the department (migration `npm run db:migrate -- --name department_directory`); settings form fields; read-only directory page under Front desk.
- Verify: `cd backend && npm run typecheck && npm test -- settings && npm run db:check`; `cd frontend && npm run gen:api && npx tsc --noEmit && npm test`.

### T-10 Shift cash summary (FR-F7)  [size: M] [depends on: none] [parallel-safe: yes] [owns files: billing report endpoint, frontdesk shift page]
- Steps: read-only endpoint grouping the caller's payments for a date and time range by mode; permission `billing.payments.record` holders see only their own; print page.
- Tests: service test that totals match recorded payments and excludes other users.
- Verify: `cd backend && npm test -- billing`; frontend `npm test -- frontdesk`.

### T-11 Admission estimate and bed reservation (FR-F8)  [size: L, split in two PRs] [depends on: none] [owns files: ipd estimate service, beds reservation]
- Steps: estimate endpoint (read-only, from tariffs); reservation record (patient, bed or ward type, planned date, expiry) with release on admit or expiry; screens. Needs its own mini design review before building.
- Verify: `cd backend && npm test -- ipd beds`.

### T-12 Policy validity on patient page (FR-F9)  [size: S] [depends on: T-4] [owns files: patients overview-tab]
- Steps: show valid/expired from `insuranceValidUntil` (field exists, `patients.prisma:104`) and link to insurance pre-auth when permitted.
- Verify: `npx tsc --noEmit && npm test -- patients`.

### T-8 Verify and cleanup  [size: S] [depends on: all]
- Run: backend `npm run typecheck && npm test`; frontend `npx tsc --noEmit && npm run lint && npm test`; update `docs/features.md` (front desk rows), `docs/manual-test-workflow.md`, `backend/README.md` if needed.

Parallel: T-1, T-2, T-3 can start together (different files). T-4, T-5, T-6 wait for T-3.

## 8. Testing strategy
Backend service unit tests (Vitest) for new fields and filters; frontend component tests with `renderWithApp` and `vi.spyOn(api)`; contract check via `gen:api` + `tsc`; manual pass with the workflow doc, sections 2 and 3.

## 9. Cross-cutting concerns
- Security: new fields are personal data; religion and nationality are sensitive; reads stay behind `patients.read`, writes behind `patients.update`; all changes audited through `diffChanges`.
- Privacy: slips show only name, MRN, doctor, token; the queue display rule (first name and last initial) is unchanged. No new data in logs.
- Accessibility: slips are print pages; forms use `Field` labels; alert strip has text, not colour only.
- Observability: audit log rows for new field edits.

## 10. Rollout and rollback
Migration is additive (nullable columns), so it can ship first and be undone by leaving the columns unused. The UI is behind existing permissions. No feature flags needed (local development only).

## 11. Docs
`docs/features.md` rows for front desk and patients; `docs/manual-test-workflow.md` sections 2 and 3; `docs/process-flow.md` front desk step 1.

## 12. Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Front desk home imports many features and creates a cycle | Med | Med | Only via `index.ts`; check lint rule |
| Moving `/frontdesk` breaks bookmarks | Low | Low | Redirect old path |
| Too many optional fields clutter the form | Med | Low | Group under "More details" collapsible section |
| `db:check` needs the shadow DB | Med | Low | Create `hospital_shadow` (docs/migrations.md) |

## 13. Acceptance criteria
- [ ] Front desk login: one page shows today's appointment counts and a needs-action list
- [ ] Token slip prints after booking
- [ ] Register a patient with the new fields; they show on the profile and in the audit log
- [ ] Old patients and emergency quick-registration still save
- [ ] Patient list filters work and are server-side
- [ ] Backend and frontend typecheck, lint and tests pass (output pasted)

## 14. Review notes for you
Answer Q1 to Q5 (defaults above are fine). Tell me anything the front desk does that is not listed here, for example cash collection at the desk, lost-and-found, or a call register.

## Changelog
- 2026-12-10 first draft.
- 2026-12-10 added the multi-specialty front desk table (ten jobs), FR-F6 to FR-F11, questions 6 to 8, tasks T-9 to T-12.
