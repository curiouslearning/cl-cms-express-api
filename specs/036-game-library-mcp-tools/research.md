# Research: Game library MCP tools

Decisions made while CLT-159 was built (2026-11-30), with what was considered.

## R1. One deps object for the REST routes and the tools

- **Decision**: `buildCms` builds `enginesDeps` and `contentItemsDeps` once and passes each to both the REST module and
  the tools, as `languagesDeps` already is.
- **Why**: the engines and content-items services take an `onChange` hook (a rebuild; for content items also the
  all-development manifest check). Tools that built their service from other deps would skip it on a notes edit.
- **Considered**: having each module return its service (changes every caller of `contentItemsModule`, which returns a
  router today).

## R2. `newest` comes from `pickLiveVersion`, passed in

- **Decision**: the inventory tools take `pickLiveVersion` as a port and apply it per slot; their folder joins
  `LIVE_VERSION_GUARDED_FOLDERS`.
- **Why**: spec 029 makes it the one place that decides the live version. The content-items feature doesn't import
  language-apps (language-apps imports content-items' types), and the clean-up's own copy of the order shows how such
  copies drift.
- **Considered**: importing it directly (safe at run time, but against the repo's port pattern).

## R3. Two live fields beside `status` (PIN P1, P2)

- **Decision**: `newest` (what the next Publish would ship) and `inLiveRevision` (what devices get now), REST's fields kept.
- **Why**: before a Publish the two differ, and both questions are real ("what will go out?", "what is out?"). Keeping
  REST's fields keeps "results equal REST" true apart from the additions; REST doesn't change.
- **Considered**: one `liveVersion` field (hides one of the two answers); dropping `status` (breaks REST parity before
  CLT-223 does it everywhere).

## R4. No `status` filter, `language` for `langCode` (PIN P5)

- **Decision**: `kind`, `engineSlug`, `language`.
- **Why**: `status` becomes one fixed value (Comment 1), and filtering by it would split a slot, so `newest` couldn't be
  worked out from the filtered list. `language` is the server's name for a language input (spec 021).

## R5. Write-log subjects named by slug (PIN P4)

- **Decision**: `TouchedField` and the registry's check accept `<x>Slug` besides `<x>Id` and `<x>Code`; engines and
  books log `engineSlug` and `coreSlug`.
- **Why**: engines and books have no id, only their permanent slug; `<x>Code` would misname them.
- **Considered**: logging the slug as `engineCode` (wrong name), or as `assetIds` (it isn't an asset).

## R6. The first `upload` tools

- **Decision**: the slug reservations are `requires: upload`.
- **Why**: REST lets every signed-in role reserve a slug, because every role can upload. The permission matrix already
  had the level; the authorization scenarios said "an upload token lists exactly the read tools", which was only true
  while no `upload` tool existed, and now say "read and upload tools".

## R7. Next steps that name the right tool

- **Decision**: refusals from these tools carry their own next step (`withNextStep`, spec 022 R10).
- **Why**: the core's generic hints speak of assets ("list the assets first") and dry runs ("a dry run shows what would
  change"), which these tools don't have. Found while trying piece 2 on the dev API.

## R8. The requirements reads (PIN P3)

- **Decision**: the list in force and its check in one language; the module hands out `get` and `check`; dates as ISO
  strings.
- **Why**: Comment 2 asks for "a game's requirements list and the check result per language". Versions and the log are
  admin history; every write is admin-only on REST, and an MCP token never acts as an admin.

## R9. The guard against release tools

- **Decision**: a contract scenario over the real registry: no tool name contains `promot`, `demot`, `publish` or
  `upload`; a fixture proves the check catches one.
- **Why**: Comment 3 keeps the check with the Manifest v2 reason; names are what a later tool would be called.

## R10. The curl upload example, checked end to end

- **Decision**: the example was run against a throwaway API (mock data, its own container): 201, a replay 200 with
  `deduped: true`, no icon 400, the same key for another language 409.
- **Why**: the docs must work as written. The run showed that the `Idempotency-Key` remembers only the slot (its
  fingerprint is kind, engine, book, language), so a changed file under an old key replays the first upload; the docs
  say to use a new key whenever the file changes. It also brought up Node's 5-minute `requestTimeout`.

## R11. Emails in results (PIN P10)

- **Decision**: shown as REST shows them.
- **Why**: the engines, content-items and requirements REST routes show these emails to every signed-in caller,
  including the same token; MCP shows nothing REST doesn't. The library's snapshot tools are different because their
  REST route hides the author from non-editors.

## R12. Tests on the mocks and on Postgres

- **Decision**: every tool's scenarios are `*.mcp.feature` files bound through `bindMcpFeature` in `*.mcp.api.steps.ts`.
- **Why**: `npm test` runs them on the mocks and `npm run test:db` on Postgres (spec 021 R9). The inventory's
  live-field scenario publishes for real with the same set-up as the REST revisions scenarios.
