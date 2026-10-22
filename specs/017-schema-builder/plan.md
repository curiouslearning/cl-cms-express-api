# Implementation Plan: CMS schema builder

**Branch**: `017-schema-builder` | **Spec**: [spec.md](spec.md) | **Research**: [research.md](research.md) |
**Data model**: [data-model.md](data-model.md) | **Contract**: [contracts/schema-builder-contract.md](contracts/schema-builder-contract.md) (v5) |
**Quickstart**: [quickstart.md](quickstart.md)

**Gate**: implementation starts only after `016-migration-rollback` is merged (its down-file check, rollback command and
round-trip test must exist, and constitution 1.4.0 must be committed). Rebase decisions belong to the orchestrator.
Open questions Q1–Q6 were answered by the user (spec, Clarifications session 2); session 4 (D10–D14: active version,
content versions, activation completeness, ports) is folded into every artifact; A13–A20 are flagged reconciliations.

## Summary

Apps get CMS-owned, immutable, numbered schema **versions**, with exactly one **active** version per app. A version
stores a CMS-native **definition** (field tree), its compiled **authoring** JSON Schema (validation + rjsf form;
`x-cms-ref` marks strict reference fields, `x-cms-source` stays as the free-text picker hint) and its compiled
**public** JSON Schema (resolved documents). An importer turns JSON Schema 2020-12 into a definition (as-is `raw`
fragments for unmodelled constructs), proven on FTM 2.1.0 to validate the same documents. Guardrails warn at depth ≥ 4
and on nested lists of objects and refuse depth > 8, cycles and unsafe patterns. The CMS suggests the next schema
version against the **latest** version; versions only go up. Saving never activates (except an app's first version);
an admin **activates** a version, refused until every content has a content version for it, and may switch back.

Contents are versioned: every save of a document stores an immutable **content version** for a target schema version
(default active): its authoring document validated against the target, its grapheme/word/sound references checked and
recorded with fingerprints, and a resolved snapshot. The newest per schema version is live; the live one for the active
version is served by the public URL (the launch preview and the game). Editors prepare a version for a new schema by
copying an existing one and validating it against the target. Staleness is computed per content version on read;
editors re-resolve. Phonics deletes of items referenced by any live version are refused; usages are listed. The content
row keeps a mirror of the served version and `apps.schema` the active compiled schema without `x-cms-ref` (T022), so the previous release keeps
working; its writes are adopted as content versions. The old fetch/reload paths keep working through import +
versioning, marked deprecated. One expand migration with a guarded down (016 rules). The standalone dev port moves to
5713.

## Technical Context

- TypeScript 6 on Node 22, Express 5, Zod 4, Ajv 8 (`ajv/dist/2020`), drizzle-orm 0.45 / drizzle-kit 0.31, `pg` 8,
  Postgres 16. **No new dependency** (ReDoS check in-house, research R9).
- Features touched: `apps` (most of the work), `phonics` (projection port, public image route, delete guards,
  usages), `src/app.ts` (ports, start-up sync), `src/config/env.ts` (port default), `src/shared/db/schema.ts`,
  `src/shared/http/cors.ts` (expose `X-Content-Schema-Version`), `docs/openapi.yaml`, `drizzle/` (0014 + down).
- Performance: compile and analysis are linear in definition size (≤ 5,000 nodes); content saves add one phonics read
  per language (≈ 100–300 graphemes/words) and a reference-row replace for one `(content, schema)` (FTM: a few hundred
  rows); content lists add one projection pass per language present, over live versions only; activation rewrites one
  mirror row per content of the app in one transaction (FTM: tens of contents, 0.7–2 MB each); content versions grow
  the database by one authoring + one resolved document per save (A14).
- Testing: Gherkin + jest-cucumber; mock and Postgres repository contracts; API scenarios on both data sources.

## Constitution Check (1.3.0 committed; 1.4.0 rules of spec 016 applied)

| Principle | Check | Status |
|---|---|---|
| I Feature-driven | New code in `src/features/apps/` and `src/features/phonics/`; cross-feature needs (`projectReferences`, `countReferences`, `usagesOf`) are ports wired in `src/app.ts`; nothing imports another feature's internals | PASS |
| II Strict types | Definition types inferred from the Zod schema (`z.infer`); records from `$inferSelect` (minus `seq`); no `any` (JSON handled as `unknown` and narrowed) | PASS |
| III BDD, test-first | Red first per task: `apps.definition`, `apps.pattern`, `apps.guardrails`, `apps.compile`, `apps.versioning`, `apps.import`, `apps.references`, `apps.activation`, `apps.content-versions` service features; repository contract additions (mock + Postgres); `apps.api.feature` and `phonics.api.feature` scenarios; FTM round-trip corpus | PASS |
| IV Validated boundaries | Zod for every body/param/query (definition schema, import body, revision param, `schemaRevision`, `basedOnVersionId`, prepare body); typed `AppError`s with the codes of contract §7; no internals in messages | PASS |
| V Persistence | Repositories only; atomic version insert, activation (app row locked, completeness re-checked, mirror rewrite, log insert) and content-version + references + mirror writes; no FKs; one generated migration `0014_schema_builder`, never edited after applying. **016 rules (1.4.0)**: ships with `drizzle/down/0014_schema_builder.sql` with a guard per dropped table/column, no `CASCADE`, checked by `npm test`, round-tripped (up → down → up) by `npm run test:db`; **expand only** (new tables, nullable columns; nothing dropped/renamed/tightened); previous release keeps working (research R15, R21); contract step (drop `schema_fetched_at`, remove deprecated endpoints) is a later release | PASS |
| VI Green build | Every task keeps typecheck, lint, test:coverage (≥ 80%), build and test:db green | PASS |
| VII Simplicity | No new dependency; deps injected (fetcher, clock, ids, ports); the old fetcher is reused for the one-time fetch; content versions are plain rows (no event store) | PASS |
| VIII Task commits | 21 tasks (T001–T021), one commit each, each green (tasks.md) | PASS |

## Migration rules applied (spec 016; constitution 1.4.0 pending commit on 016)

- `npm run db:generate -- --name schema_builder` produces `drizzle/0014_schema_builder.sql`; the same task commits
  `drizzle/down/0014_schema_builder.sql` (data-model.md): statements in reverse order of the up, separated by
  `--> statement-breakpoint`; `-- guard: table` for `app_schema_versions`, `app_schema_activations`,
  `app_content_versions`, `app_content_references`; `-- guard: column` for `apps.active_schema_id`,
  `app_contents.synced_at`; no `CASCADE`; reversible (no `-- irreversible:`).
- Every migration ships a down and is covered by the up → down → up round trip: 016's `rollback.db.feature` walks every
  journal migration, so 0014 needs no feature-specific round-trip test; T001 runs `npm run test:db` and the commit body
  records it. One migration for the whole feature: every later task only reads/writes the tables T001 creates.
- Expand/contract: this release adds only; `apps.schema`, `apps.schema_version` (= the active version's),
  `app_contents.data`, `app_contents.schema_version` (= the mirror of the served content version) stay written so the
  previous image runs on the new schema. Removal of the deprecated endpoints and of `apps.schema_fetched_at` is a later
  contract release with its own migration and down.
- Rollback note for devops (research R15): after the first start, `app_schema_versions` holds the legacy import, so
  `db rollback` past 0014 needs `--allow-data-loss` (exit 3 otherwise); the runbook's answer is to keep the schema
  forward, which the previous release supports. A rollback past 0014 loses the version history, activations and content
  versions; the active compiled schema survives in `apps.schema` and the served documents in `app_contents.data`.
- If 016 is merged with a different journal head, the migration is generated after rebasing (its number follows the
  head); the down file name follows the generated tag.

## Project Structure

```
specs/017-schema-builder/        spec, research, data-model, contracts/schema-builder-contract.md, quickstart, tasks
drizzle/0014_schema_builder.sql, drizzle/down/0014_schema_builder.sql, drizzle/meta/*
src/config/env.ts                 PORT default 5713                               (changed)
src/features/apps/
  apps.definition.ts      format (Zod), types, structural checks          (new)
  apps.pattern.ts         pattern compile + ReDoS check                   (new)
  apps.guardrails.ts      depth, nested lists, cycles                     (new)
  apps.compile.ts         definition → authoring + public JSON Schema     (new)
  apps.versioning.ts      semver precedence, version suggestion, changes  (new)
  apps.import.ts          JSON Schema → definition (raw, warnings)        (new)
  apps.references.ts      collect, resolve, fingerprint, staleness        (new)
  apps.content-versions.ts live/served selection, mirror source, public document choice, adoption plan (new, pure)
  apps.json-schema.ts     registers x-cms-ref; compiles stored versions   (changed)
  apps.schema.ts          new tables and columns                          (changed)
  apps.repository*.ts     versions, activations, content versions, references, mirror (changed)
  apps.service.ts         apps and contents; schema versions and activation may split into
                          apps.schema-versions.service.ts, start-up sync into apps.startup.ts (changed / new)
  apps.routes.ts, apps.validation.ts, apps.types.ts, index.ts             (changed)
  fixtures/ftm-definition.json                                            (new)
  __tests__/fixtures/ftm-english-full.json, ftm-arabic-full.json          (new, test corpus)
src/features/phonics/     projection port, public image route, guards, usages (changed)
src/app.ts                ports, start-up sync                            (changed)
src/shared/http/cors.ts   expose X-Content-Schema-Version                 (changed)
docs/openapi.yaml         new and deprecated operations                   (changed)
README.md, env.README.md, .env.example   ports 5713 / 5712 / 3000         (changed)
```

## Complexity Tracking

| Deviation | Why | Simpler alternative rejected |
|---|---|---|
| Two compiled schemas stored per version | The form validates `{type,id}` references, the game receives resolved objects; storing both keeps versions immutable if the compiler changes | Compile on read (versions could drift); one schema with both shapes (lets editors write fake resolved objects) |
| Resolved document stored next to the authoring document, per content version | D7/D8: a frozen public snapshot that changes only on an editor action or an activation | Resolve on each public read (would change published content silently) |
| Append-only content versions (two documents per save) | D11: several versions per schema version, newest used; immutable history; activation switches without rewriting | One row per `(content, schema)` overwritten (contradicts D11's "several … the newest is used") |
| Mirror columns on `app_contents` and `apps.schema` kept in sync, plus `synced_at` and adoption | Expand/contract (016): the previous release must keep working and its writes must not be lost | Let the previous release read stale columns (it would validate and serve documents of another schema version) |
| A start-up sync (writes on first start: legacy import + activation, adoption, orphan sweep) | D1/D14: existing apps migrate without anyone acting; previous-release writes become versions; idempotent | A manual `db` command (an extra deploy step); lazy import on first read (writes on GET paths) |
| In-house ReDoS heuristic | Constitution V forbids native builds; avoids a dependency for ~100 lines | `re2` (native), `re2-wasm`/`safe-regex2` (new runtime dependencies) |
