# 0026. GPS-required staff self check-in

Date: 2026-12-20 · Status: Accepted

## Context

Staff check themselves in and out from the staff home (`POST /hr/me/attendance/check-in` and `/check-out`). Nothing showed where that was done from, so a check-in from home or on the way counted the same as one at the hospital. The front desk reads the result as "the doctor is here", and payroll counts it as a day worked.

## Decision

- Self check-in and check-out send the browser's GPS position (`latitude`, `longitude`, `accuracyMeters` from the Geolocation API, high accuracy, 15 s timeout). Without it the request is a validation error; the browser asks the staff member for permission, and a refusal tells them to allow location access.
- The hospital profile holds the hospital's point (`latitude`, `longitude`) and a check-in radius (`geofenceRadiusMeters`, default 300 m, 50 to 5000). An admin sets the point by typing it or with "Use my current location" while standing inside the hospital.
- The API refuses, with 422:
  - `HOSPITAL_LOCATION_NOT_SET` until the hospital point is set;
  - `LOCATION_TOO_INACCURATE` when the reported accuracy is worse than 200 m (it could not tell inside from the street);
  - `OUTSIDE_HOSPITAL` when the haversine distance (`common/geo.ts`) is more than the radius; the message says how far, e.g. "You are 1.2 km from the hospital."
- An accepted check-in or check-out stores, on that day's `hr.hr_attendance` row: position, accuracy, distance from the hospital, IP and user agent, separately for check-in and check-out. HR can see them on the attendance calendar ("Inside hospital (GPS)", distance and accuracy).
- HR-marked times (`/hr/attendance/check-in`, source `HR`) need no GPS and store none: HR marks for people who could not check in themselves.
- The audit summary says "self, GPS, 85 m from hospital"; it never repeats the coordinates.

## Privacy

- Location is read only at the moment of pressing Check in or Check out. There is no background or continuous tracking, and nothing is stored when a check-in is refused.
- It is used for attendance only, shown only to those who can see attendance (`hr.attendance.*`), and not shared with other modules (`presenceOn`, used by the front desk, says only present or left).

## Consequences

- Staff must check in from a device with location services (a phone in practice); desktop browsers without GPS often report accuracy worse than 200 m and are refused. HR marking is the fallback.
- GPS can be spoofed by a determined user; IP and user agent are kept so HR can question an odd pattern. This is a deterrent and a record, not proof.
- A hospital spread across distant buildings needs a wider radius; one point per hospital, not per branch, for now.
- Rows from before this change have no location ("No location recorded").
