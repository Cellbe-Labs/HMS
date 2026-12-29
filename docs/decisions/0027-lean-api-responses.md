# 0027. Lean, named API responses

Date: 2026-12-29 · Status: Accepted

## Context

`GET /auth/me` returned the whole user row (version, failed login count, lock time, tenant ids) and ~170 permission strings. The dashboard made about 90 requests: four stat cards fetched a list with `pageSize=1` only to read `total`, and several pages counted rows in the browser from 100-row lists, which gave wrong numbers above 100 rows.

## Decision

- Every response has one named type: a schema under `components/schemas` in `backend/openapi.yaml` (used by `$ref`, no inline bodies), generated into `frontend/shared/api/openapi.d.ts`, a same-named export in `features/<module>/types.ts` checked by that feature's `contract-check.ts`, and an explicit return type on the backend mapper. Lists use a `...Summary` type, details a `...Detail` type. Never `any`, `unknown` or `Record`.
- Mappers list fields by name. Never spread or return a database row. Responses never carry `hospitalId`, `branchId`, `createdBy`, `updatedBy`, `deletedAt`, or encrypted or hashed values. `version` is returned only where the client sends it back for an optimistic-lock edit.
- Counts, totals and "today" state are computed in the backend and returned as final numbers, through a `/summary` style endpoint. A screen does not fetch a list to read `total` or to count rows.
- Pickers fetch only when opened, with a debounced server `?search=` and a page size of 20.
- `backend/src/test/response-keys.ts` fails the API tests when a response contains a forbidden key.

## Consequences

- A new route needs its named schema and mapper before it merges, and a summary endpoint when a screen needs counts.
- The dashboard uses one summary call. Pickers cannot show "no items exist" until opened.
