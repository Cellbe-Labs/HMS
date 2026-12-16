# 0025. OPD session status, delays and no-show grace

Date: 2026-12-16 · Status: Accepted

## Context

Doctors have a weekly OPD schedule (staff module), and appointments turns it into slots. On the day, nothing said whether a doctor's OPD had actually begun, was paused, or was over, or that the doctor was running late. The front desk learnt this by phone, kept booking into a finished OPD, and could mark a patient as a no-show the minute their slot time passed.

What we read (16 Dec 2026):

- HL7 FHIR R5 Schedule (hl7.org/fhir/schedule.html): a schedule is a container of bookable slots for one actor; whether a full slot may still be booked ("overbooking") is left to "the server business rules".
- HL7 FHIR R5 Slot (hl7.org/fhir/slot.html): slots are free, busy or busy-unavailable; a slot can carry an `overbooked` flag; slots for walk-ins are marked by appointment type.
- HL7 FHIR R5 Appointment status value set (hl7.org/fhir/valueset-appointmentstatus.html): `arrived` (on site, waiting), `checked-in`, `fulfilled`, `noshow` ("did not appear for the appointment"), `cancelled`.
- Wikipedia, Queue management system: numbered tickets and a display of the number last called are the usual pattern; people waiting are told the expected wait.
- Wikipedia, Waiting room: a receptionist gives "information about the expected waiting period"; patients are seen in appointment order, emergencies first.

Could not read: nhm.gov.in (home page has no OPD guidance), abdm.gov.in and its Scan and Share page (no body text returned), NABH (403), AIIMS OPD page (timed out), NHS England access and DNA policy pages (empty), and several Wikipedia scheduling pages (404). Nothing here rests on NABH, NHM or ABDM text.

## Decision

- Each doctor has one OPD session per day, status `NOT_STARTED`, `IN_PROGRESS`, `PAUSED` or `ENDED`, with start, pause and end times (table `appointments.appointments_opd_session`, one row per doctor and day, created on first change, optimistic locking). No row means not started.
- The doctor runs their own session (`appointments.session.run`, doctor role, own login only); the front desk can run any doctor's (`appointments.session.manage`). Every change is audited.
- A doctor on leave, or with no OPD session that day, cannot start. Calling the next patient starts a not-started session, and is refused while paused or ended. A session cannot start again once ended.
- Ending while patients are still booked, waiting or with the doctor needs a second, confirmed request; the first answer lists them (token, name, status) so the desk can move or cancel them.
- A delay (minutes plus a plain reason, for example "In surgery, starting about 10:30") can be set before or during the session and is shown beside the doctor on the front desk, booking and queue screens. Starting or resuming clears it. This is the "expected wait" the queue and waiting-room sources describe, said by the doctor's side, not guessed by the desk.
- New bookings, walk-ins, moves, doctor assignment and check-ins for an `ENDED` session are refused with a plain message. `NOT_STARTED` and `PAUSED` sessions still take them.
- No-show (FHIR `noshow`) only after the slot time plus a grace period plus any delay the doctor announced: `OPD_NO_SHOW_GRACE_MINUTES`, default 15.
- Overbooking: FHIR leaves it to local rules, so it is a setting, not a fixed number. Scheduled slots stay one patient each; walk-ins per doctor per day are capped by `OPD_WALK_IN_LIMIT` (default 0, no cap).

## Consequences

- One more table and two settings; the queue board and doctor list carry the session status, so the desk no longer needs a phone call to know a doctor has started.
- The grace period and walk-in cap are hospital-wide env settings. Moving them into hospital settings (per department) is a later change.
- The status is per doctor and day, not per session block: a doctor with morning and evening OPD pauses between them rather than ending.
