# Research: Manifests in the API (#121)

Decisions taken while planning, each with the reason and what else was weighed. Product decisions that the sources
did not settle were the spec's questions Q0 to Q11; George decided them on 16 Dec 2026 (spec, "Decided by George"):
every recommendation, plus a rollback warning in the preview (Q7, R16 below) and pin moves for the audit log #118
(Q8, out of scope here). R15 records what reversing a decision later would cost.

## R1. A new feature folder, not the old `manifests` feature

- **Decision**: a new feature `src/features/game-manifests` with new tables `game_manifests` and
  `game_manifest_entries`, mounted at `/api/game-manifests`. The old `src/features/manifests` (R-36), its table
  `manifests` and `/api/manifests` are not touched; #45 removes them.
- **Rationale**: the old model is built on channels (`development`/`production`), a protected `all-development`
  manifest reconciled at start-up, entries that pin only the language pack (`pinnedVersion`) or track a channel, and a
  `publicUrl` that nothing writes (DEVSPEC 27). None of that matches "pin each tier". Reusing the table would mean
  reshaping its JSON entries while the old routes still read and write them (and the start-up reconcile rewrites one
  row), which breaks expand/contract. Its rows also hold old curated manifests that must be exported, not migrated
  (#45).
- **Reused**: ideas only: entry validation against existing content (`manifests.resolve.ts`), the summary/detail
  split, and the 500-entry limit.
- **Alternatives**: (a) extend `manifests` in place: rejected above; (b) take over `/api/manifests` now: pulls #45
  forward before cutover (spec Q10).
- **Naming**: code and routes say `game-manifests`/`gameManifest` so the two features cannot be confused; the product
  word stays "manifest". Q10 was decided A; moving to `/api/manifests` later changes only the mount path and OpenAPI paths.

## R2. Entries in their own table, not a JSON column

- **Decision**: `game_manifest_entries` rows (one per game in a manifest) with `position`, pins as content item ids.
- **Rationale**: "which manifests pin version X" is needed for the delete refusal, the superseded clean-up and
  `content_items_list.pinnedBy`; with rows it is an indexed query in Postgres and a filter in the mock. Reordering is
  an update of `position` values in one transaction (the language-apps overrides already do this).
- **Alternative**: `entries json` like the old table: simpler writes, but every pin lookup scans every manifest.

## R3. Pin by content item id, not by version number

- **Decision**: each entry stores `engine_item_id`, `core_item_id` (null for two-tier games) and `lang_item_id`.
  Version numbers are read from the content items when shown.
- **Rationale**: an item id is the pack id that the v2 files carry; it is unique and immutable, and it says which
  slot it belongs to (kind, engine, book, language), so a pin can be checked against its entry. A version number needs
  the slot to be meaningful and the allocator could in theory reuse nothing, but the id is what Publish needs anyway.
- **Rule**: a pin must name an item of the right kind whose `engine_slug`, `book_slug` and (for lang) `lang_code`
  match the entry and manifest, and whose `pack_bytes` is not null (ready), else 422.

## R4. Where the version choice moves: one replacement for `pickLiveVersion` in the assembler

- **Decision**: `assembleLanguageApps` gains a second source of truth. Today it groups language packs and calls
  `pickLiveVersion` for each slot (DEVSPEC 21.2). It becomes `assembleManifestApps(inputs, manifest)`: one app per
  entry, in entry order, with the pinned items looked up by id; problems as today plus `pinned-version-missing`
  (a pinned id with no item). The old function stays for the change-over (R7) and for listing "available to add"
  games (groups of language packs not in the manifest).
- **Rationale**: every consumer (`buildAll` for Publish and preview, `build` for language assets, activity library,
  requirements tools, Home) already goes through `createLanguageAppsBuilder`; changing what the builder reads changes
  all of them at once and keeps their output types (`LanguageAppList`) the same. `pickLiveVersion` was written as
  "the one place that decides which version is live; a later rule changes only this function"
  (`language-apps.live-version.ts`).
- **Type changes (additive)**: `LanguageApp` gains `manifest: {id, version} | null` per list, and per pack `newest:
  {id, version}`; `AppProblem` gains `{ code: 'pinned-version-missing', kind, itemId }`; `state` keeps `on | off |
  removed` (`removed` = has a language pack, not in the manifest; listed after the entries, sorted by title as
  today).
- **Guard**: `LIVE_VERSION_GUARDED_FOLDERS` keeps forbidding version comparisons outside the chosen places; the new
  "newest" figure for display uses `pickLiveVersion`.

## R5. Which manifests Publish reads, and the seam with #122

- **Decision**: one function in the game-manifests feature, `publishedManifestOf(langCode)`, returns the language
  manifest. The builder uses it. #122 adds a `state` column (with a default that keeps every existing language
  manifest published) and changes this one function to choose by state.
- **Rationale**: the seam is a single, named function plus a nullable/defaulted column added later; nothing in this
  change's tables needs reshaping for states, promote or demote. Promote/demote routes, the cross-check gate and their
  audit events (#63) are all #122's.

## R6. Concurrency: version check on writes

- **Decision**: every write takes an optional `expectedVersion`; when given and different, 409 `MANIFEST_CHANGED`
  `{ version }`. Writes run in one transaction that locks the manifest row (`select … for update` in Postgres; a
  per-manifest promise chain in the mock), bump `version`, set `updated_at`/`updated_by`. A write that changes nothing
  returns 200 with the unchanged manifest and does not bump.
- **Rationale**: two editors and an AI may edit the same list; the Apps tab routes and existing MCP tools send no
  version and keep "last write wins" as today.

## R7. The change-over: a start-up step, not SQL

- **Decision**: `ensureLanguageManifests` runs in `startCms` (before serving, like the old reconcile and the apps'
  start-up sync). For each language with no language manifest, in one transaction per language: build today's app list
  with the existing assembler (`pickLiveVersion`, overrides, `byListOrder`), and write a manifest (`version` 1,
  `updated_by` `system`) with one entry per app whose state is not `removed`, `position` 1…n in list order, `title` =
  the override title (null when default), `enabled` = state `on`, pins = the chosen pack ids. A language whose app has
  a missing slot (no engine pack, no core pack) gets the entry with that pin null; it keeps its problem, as today.
  Logged per language; an error stops the start-up (spec clarification).
- **Rationale**: the order uses the root collation (`compareText`) and the pick rule is TypeScript; doing it in SQL
  would duplicate both and risk a different result (SC-001). Start-up placement also covers a database loaded by the
  content copy from an older source, and a language created by the previous image during a deploy. It is idempotent:
  the unique index on (`lang_code`) where `purpose = 'language'` makes a second insert fail, so concurrent starts
  cannot make two.
- **Proof**: a scenario builds the preview and `generateV2Files` output before the step (old builder) and after it
  (manifest builder) on the fixtures and on a randomized set of packs/overrides, and requires equal bytes.
- **Alternatives**: an operator command (`db adopt-manifests --dry-run`) like `register-library`: rejected because
  Publish would read empty manifests until someone runs it. Lazily on first read: a GET that writes.
- **Language create**: `languages.service` gets a port `onCreated(code)` that makes the empty language manifest in
  the same transaction path (languages repository `create` hook, like `deleteDependents` for delete).

## R8. Keeping the old choices in step (expand phase)

- **Decision**: while `language_app_overrides` exists, every change to a language manifest's `enabled`, `title` or
  order also writes the equivalent override rows through the existing overrides repository, in the same transaction
  (Postgres) or right after (mock). Removing an entry writes state `removed`; adding one writes state `on`.
- **Rationale**: expand/contract (constitution V): if the previous image is started again (deploy rollback), it
  publishes the same games, titles and order. It cannot know pins, so it sends the newest versions; the deploy
  runbook says so. Contract (dropping `language_app_overrides` and this dual write) belongs to #124 or #45.
- **Cost**: one extra write path, covered by one scenario family ("the previous image's list equals the manifest's
  list except versions").

## R9. Versions that manifests pin (R-19)

- **Decision**: `content-items` gets a port `pinnedBy(itemIds) → Map<itemId, {manifestId, name, langCode}[]>` wired
  from game-manifests in `src/app.ts`. `DELETE /api/content-items/:id` refuses with 409 `VERSION_IS_PINNED`
  `{ manifests }` before the `VERSION_IS_LIVE` check; `force=true` does not override it (Q6 A). The superseded rule
  adds "and not pinned". `content_items_list`/`_get` add `pinnedBy`.
- **Cross-feature direction**: game-manifests depends on content-items (reads items) and content-items depends on
  game-manifests only through a port (no import cycle, architecture test).

## R10. Revisions record the manifest behind each file

- **Decision**: add a nullable `manifests json` column to `revisions`: `[{ langCode, manifestId, version }]`, filled by
  Publish; for a rollback, copied from the target revision. `Revision` and `RevisionDetail` gain an optional
  `manifests` field. Old rows stay null.
- **Rationale**: FR-019; it lets a later "rollback restores pins" (Q7 B) or the audit log (#63) say which manifest
  version shipped. Nullable column: expand-safe.

## R11. Published format and the parent app contract

- **Decision**: no change to `src/features/v2-format` schemas; `schemaVersion` 2 (Q0 A). `parent-app-contract.md`
  1.1 → 1.2: sections 1 and 14 wording ("a language is the manifest" → "each language file is made from that
  language's manifest; other manifests are not published in this version"), section 9.3 note that a new pack id now
  appears when staff move a pin. Samples unchanged: `developer-spec.samples.feature` must pass without
  `UPDATE_PARENT_APP_SAMPLES`.
- **Developer spec** (`game-developer-spec.md`): sections 11.1, 11.7, 11.8 and checklist item 13: an upload ships once
  staff add the game or move the pin; `newest` no longer means "what the next Publish ships"; `pinnedBy`.

## R12. Content copy (R-50)

- **Decision**: `game_manifests` (language column `lang_code`) and `game_manifest_entries` (parent row) join the
  moved tables in `copy-plan.ts`, after `content_items` and `language_app_overrides`. No files. A source bundle from
  before this change has no such tables: the load is refused anyway unless heads match (exit 7), and after a load the
  start-up step makes manifests (R7). Bundle format stays v2 (table list is data inside it).

## R13. MCP

- **Decision**: `game_manifests_list` (`language?`, `purpose?`) and `game_manifests_get` (`id`, or `language` for the
  language manifest), `read`. People as `{ userId, role, active }` via the existing `personOf`. The `language_apps_*`
  tools are unchanged in name and schema; they call the overrides service, which now writes the manifest (R8 inverse:
  the Apps tab service becomes an adapter over the manifest service). Tool count 56 → 58 (it may differ after #113
  merges; recount at merge).
- **No write tools** (Q9 A).

## R14. Performance

- Publish today: six reads for all languages (`loadLanguageAppsInputs`). With manifests: plus two reads (all language
  manifests, all their entries). Reading one manifest: three reads (manifest, entries, the content items of its
  slots) plus the per-entry asset check when asked (`?include=checks`, off by default because it opens the library).
  Expected well inside SC-007; measured by hand on the test server's data (quickstart).

## R15. What reversing a decision later would cost (all decided A on 16 Dec 2026)

| Question | If answered differently |
|---|---|
| Q0 B (format v3) | v2-format schemas, generator, validator, samples, contract 2.0; the parent app team must agree; +4 to 6 tasks |
| Q1 B (auto-add) | an upload hook in content-items adds an entry to the language manifest; +1 task |
| Q2 B (pin live revision) | R7 reads the live revision's files for apps in it, falls back to newest for the rest; +1 task; preview no longer identical |
| Q3 B (adapters in #124) | Publish stays on the old builder until #124; this plan's PR 2 moves to #124 |
| Q4 B (multi-language) | entries gain `lang_code`; addressing work in #65; +3 tasks |
| Q6 B/C | delete refusal replaced by a problem or a pin move; ±1 task |
| Q7 B | rollback rewrites entries from the target revision; +2 tasks (the R16 warning would then go) |
| Q8 B | a `game_manifest_versions` table with each saved list; +3 tasks (pin moves are logged by #118 either way) |
| Q9 B | 4 to 6 write tools; +2 tasks |
| Q10 B | mount at `/api/manifests` after removing the old routes (part of #45) |
| Q11 B | `enabled` column dropped; off apps become not in the manifest at change-over |

## R16. The preview's warning after a rollback (George's addition to Q7)

- **Decision**: `RevisionPreview` gains an optional `rollbackWarning`, present only when the live revision is a
  rollback (`comparedTo.rollbackOf` not null) **and** at least one app in the preview's comparison has a pack whose
  pinned version differs from the live files:
  `{ code: 'REPUBLISHES_CURRENT_PINS', liveRevision, rollbackOf, message, apps: [{ langCode, appId, title, packs:
  [{ kind, live: {id, version} | null, pinned: {id, version} }] }] }`, apps by language code then the language
  file's order, capped at 200 with `appsTotal`. It is worked out from the same comparison as `changes` (pack changes
  of apps present in both), so it costs no extra read. Apps added or dropped are already listed in `changes` and are
  not repeated.
- **Where it shows**: `GET /api/revisions/preview` and `revisions_get_status.pending` (same body). The Home summary's
  reduced `pending` keeps its shape (it already carries `comparedTo.rollbackOf`); adding the warning there is #123's
  or #111's choice. Publish itself is not changed and never refuses because of it.
- **Why not a warning on `POST /api/revisions`**: the warning is for the person deciding; the existing revision
  `warnings` are about what happened during a publish (for example `CDN_PURGE_FAILED`).
- **Alternatives**: a confirmation flag on Publish after a rollback (blocks, which George did not ask for); comparing
  with the rollback's target revision instead of the live files (the live files are the target's files, restamped,
  so the result is the same).
- **Tests**: service scenarios (rollback live, pins equal → no warning; pins differ → warning naming the app and
  pack; ordinary publish live → none; pin moved back → app gone), API scenario on mocks and Postgres, contract test.
