# Research: Tokens can't change app-facing content without Publish

## R1 — How a route becomes session-only

- **Decision**: add `requireSession()` (from `src/shared/auth/auth.ts`) to the route, before `requireRole`.
- **Rationale**: it is the guard spec 024 already uses for publish, promote and demote; it is tagged `sessionOnly`, so
  the contract test checks that `docs/openapi.yaml` documents the operation as `cookieAuth` only.
- **Alternatives considered**: a new `session` mount (would make the reads session-only too, breaking MCP-adjacent
  REST reads); a check inside the services (services never see the credential, Principle I).

## R2 — Guard order

- **Decision**: session, then role.
- **Rationale**: an upload token on an editor route would otherwise get the role message, which hides the real rule;
  publish and rollback already use this order (spec 032 AC16, spec 036 AC13).

## R3 — The inventory of token-reachable writes

- **Decision**: read every `router.post|put|patch|delete` under a `signed-in` mount at `2cc80f2`, cap the role by the
  token permission (`edit` → `user`, `upload` → `contributor`), and classify what each changes (spec.md table).
- **Finding**: admin-only routes (`/api/apps` schema and app writes, `/api/requirements` writes) are never reachable by
  a token, because a token never acts as admin. No MCP tool performs any of the four writes.
- **Finding**: gameplay documents and library media are served live at public URLs. Recorded as an open decision in
  the spec; not changed (it would contradict R-15, R-24, R-38).

## R4 — Existing scenarios that rely on a token reaching these routes

- **Decision**: rewrite them in the same task commit as the guard (for example "An edit token cannot request a
  publish" in `publishing.api.feature`, which asserted 202 for a token's rebuild request).
