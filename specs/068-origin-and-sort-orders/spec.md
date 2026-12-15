# Feature Specification: Origin check on signed-in changes, and locale-independent sort orders

**Feature Branch**: `feature/068-origin-and-sort-orders` (stacked on `feature/083-token-session-only`)

**Created**: 2026-12-11

**Status**: Ready (clarified)

**Input**: Git Issue #68 "Security and consistency fixes from reviews": check the `Origin` header on signed-in
changes (today only the session cookie's `SameSite=Lax` protects Publish and Rollback), and make the three remaining
sort orders (apps, engines, languages) independent of the server's language setting. Its third part (Docs) is done
(PR #79) and out of scope.

**Issue**: #68 in curiouslearning/cl-cms-express-api; the folder number matches it

**Requirements touched**: R-01 and R-05 (how a signed-in change is accepted), R-41 (the refusal uses the error
envelope), R-45 (security headers and CORS family); R-06, R-17 and R-22 (the order of languages, engines and schema
apps). No new requirement id: these make existing requirements hold on every machine and against cross-site requests.

## Overview

1. **Origin check.** A browser on another site can make a signed-in person's browser send a request to the CMS. The
   session cookie is `SameSite=Lax`, which stops cookies on most cross-site writes, but that is one layer and depends
   on the browser. Browsers send an `Origin` header with every cross-origin write; the API will refuse a change made
   with the session cookie when that header names an origin the CMS does not trust.
2. **Sort orders.** Languages (by code), engines and slugs (by slug) and schema apps and gameplay documents (by
   name) are sorted with `localeCompare` without a locale, which follows the host's ICU locale. The library already
   uses the root collation (`compareText` in `src/shared/data/collation.ts`); these three will too, so a list sorts the
   same on every machine and in both data sources.

## Words used in this spec

- **Change**: a request with method `POST`, `PUT`, `PATCH` or `DELETE`.
- **Signed-in change**: a change under a `signed-in` or `session` mount whose caller was recognised by the session
  cookie (credential `session`; the test identity header counts as one, as everywhere else).
- **Trusted origin**: the request's own origin (the `Origin` host equals the request's `Host`), the origin of
  `PUBLIC_API_BASE`, an origin in `CORS_ORIGINS`, or, outside production, any `http(s)://localhost` or `127.0.0.1`
  origin (the same rule CORS already uses).

## Clarifications

### Session 2026-12-11 (answered by the implementing agent from the issue, the living documents and the deploy setup; no human was asked)

- Q: Which requests are checked? → A: Signed-in changes only (see "Words"). Reads, bearer-token calls (no ambient
  credential, nothing to forge) and public mounts (`/api/session`, `/api/oauth`, previews) are not.
- Q: What if a change has no `Origin` header? → A: It is accepted. Browsers send `Origin` on every cross-origin
  `POST`/`PUT`/`PATCH`/`DELETE`; tools such as curl and server-side scripts send none and cannot carry a victim's cookie.
- Q: `Origin: null` (sandboxed frames, such as previews, and some redirects)? → A: Refused: it is never trusted.
- Q: Which origins are trusted in the deployed test stack, where the web app and `/api` share one origin behind Caddy
  and `CORS_ORIGINS` is unset? → A: The request's own host and `PUBLIC_API_BASE` (both the shared origin there), so the
  web app keeps working with no configuration change.
- Q: The refusal? → A: 403 `FORBIDDEN`, message "This change must come from the CMS's own site", before the route
  runs. The rejected origin is not echoed.
- Q: Which comparator replaces `localeCompare`? → A: The shared `compareText` (root collation, case and accents
  distinct), as the library and language apps already use. For lowercase codes and slugs the order is unchanged; for
  names it can differ from a host whose locale is not English-like.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A cross-site page cannot make a change with a staff member's session (Priority: P1)

**Why this priority**: Publish and Rollback release content to every learner; a forged request must not reach them.

**Independent Test**: with a session, POST to a signed-in route with `Origin: https://evil.example` → 403 and nothing
changes; the same request with the CMS's own origin, or with no `Origin`, succeeds.

**Acceptance Scenarios**:

1. **Given** an editor with a session, **When** they publish with `Origin: https://evil.example`, **Then** 403
   `FORBIDDEN` and no revision is recorded.
2. **Given** an editor with a session, **When** they create a language with `Origin: null`, **Then** 403.
3. **Given** an admin with a session, **When** they add a user (a `session` mount) from an untrusted origin, **Then**
   403.
4. **Given** an editor with a session, **When** they make the same change with an `Origin` whose host is the request's
   own host, with the `PUBLIC_API_BASE` origin, with an origin in `CORS_ORIGINS`, or with no `Origin`, **Then** it
   succeeds.
5. **Given** a bearer token, **When** it makes a change with an untrusted `Origin`, **Then** the origin is not checked
   (the token's own rules apply).
6. **Given** an editor with a session, **When** they read (GET) with an untrusted `Origin`, **Then** it is not
   refused by this check (CORS still decides whether the browser may read the answer).
7. **Given** production (`allowLocalhost` off), **When** a change comes from `http://localhost:5173`, **Then** 403.

### User Story 2 - Lists sort the same on every machine (Priority: P2)

**Independent Test**: with the host's locale order replaced by a different one, the languages, engines, slug
reservations, schema apps and gameplay documents still come back in the root collation order.

**Acceptance Scenarios**:

1. **Given** a host whose text comparison differs from the root collation, **When** the languages are listed,
   **Then** they are in root-collation order of their codes.
2. The same for engines and core slugs (by slug, cores by engine then slug) and engine slug reservations.
3. The same for schema apps (by name, then id) and gameplay documents (by name, language, then id).

### Edge Cases

- `Origin` with a path or trailing slash (non-standard): normalised to scheme, host and port before comparison; an
  unparsable value is untrusted.
- A trusted origin differing only in case of the host: URL parsing lowercases it, so it is trusted.
- Postgres and the mocks share the comparators, so both data sources keep the same order.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: A signed-in change whose `Origin` header is present and not a trusted origin MUST be refused with 403
  `FORBIDDEN` before the route runs, changing nothing.
- **FR-002**: `Origin: null` and unparsable values MUST be untrusted.
- **FR-003**: A signed-in change without an `Origin` header, a read, and any bearer-token call MUST NOT be refused by
  this check.
- **FR-004**: Trusted origins MUST be: the request's own host, the `PUBLIC_API_BASE` origin, `CORS_ORIGINS`, and
  outside production any localhost or 127.0.0.1 origin.
- **FR-005**: Languages, engines, engine and core slug reservations, schema apps, app summaries and gameplay document
  lists MUST be ordered with the shared root collation (`compareText`), not the host locale, in both data sources.
- **FR-006**: The living documents MUST describe the check (DEVSPEC 6.1, 6.3, 6.7) and the orders.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Every signed-in change from an untrusted origin in the scenarios is refused, and every one from the CMS's
  own site succeeds.
- **SC-002**: No `localeCompare` without a locale remains in the apps, engines and languages repositories.
- **SC-003**: The web app needs no change and the deployed stack no new configuration.

## Assumptions

- The web app and the API share an origin in the deployed stack (Caddy serves the SPA and `/api`), per
  `deploy/test-vm.env.example` and the infra repo's `stack/README.md`.
- `X-Mock-User` (tests only) counts as a session, so the check applies to it too; existing scenarios send no `Origin`.
- Other `localeCompare` uses (users, manifests, tokens, revisions, phonics) are outside #68's three named orders and
  are left as they are.
