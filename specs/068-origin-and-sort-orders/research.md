# Research: Origin check and sort orders

## R1 — Origin check versus a CSRF token

- **Decision**: check `Origin` on signed-in changes.
- **Rationale**: the issue asks for it; browsers send `Origin` on every cross-origin `POST`/`PUT`/`PATCH`/`DELETE`
  (Fetch standard), so together with `SameSite=Lax` it closes cross-site writes without a token round trip or a web app
  change.
- **Alternatives**: a synchronizer or double-submit token (needs web app changes); `Sec-Fetch-Site` (not sent by every
  browser still in use; may be added later).

## R2 — Which origins are trusted

- **Decision**: request's own host, `PUBLIC_API_BASE`, `CORS_ORIGINS`, localhost outside production.
- **Rationale**: the deployed stack serves the SPA and `/api` from one origin behind Caddy, with `PUBLIC_API_BASE` set
  to it and `CORS_ORIGINS` unset (`deploy/test-vm.env.example`, infra `stack/README.md`); the development web app runs
  on localhost; any other site the API trusts for credentialed CORS is in `CORS_ORIGINS`.

## R3 — Missing Origin

- **Decision**: accept. Non-browser clients cannot hold a victim's cookie; browsers always send `Origin` on the
  cross-origin writes this check is about.

## R4 — Testing locale independence

- **Decision**: in a scenario, replace `String.prototype.localeCompare` with a reversed comparison (restored after),
  then sort with the feature's exported comparators and expect the root-collation order.
- **Rationale**: the host ICU locale cannot be changed inside a running Node process; this reproduces "the host sorts
  differently" and fails while any comparator still calls `localeCompare`.
