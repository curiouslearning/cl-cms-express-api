# Data Model: Game asset requirements (API)

The public shapes are in the [contract](contracts/game-asset-requirements-contract.md) (section 3). This file covers
what is stored and how it changes.

## Tables (one migration, `<NNNN>_requirements`)

### `engine_requirement_versions`: one row per saved version, never updated

| Column | Type | Notes |
|---|---|---|
| `id` | text, primary key | a UUID |
| `engine_slug` | text, not null | the game |
| `core_slug` | text, not null, default `''` | the book, or `''` for the game's own list |
| `revision` | integer, not null | 1, 2, 3 … per (`engine_slug`, `core_slug`) |
| `note` | text, not null | |
| `rules` | json, not null | `Rule[]` as saved (contract section 3) |
| `source` | text, not null | `admin`, `import` or `package` |
| `created_at` | timestamp (3) with time zone, not null | |
| `created_by` | text, not null | the email of whoever saved, imported or uploaded it |

Unique: (`engine_slug`, `core_slug`, `revision`), `engine_requirement_versions_scope_revision_unique`.

### `requirement_activations`: one row per activation, never updated

| Column | Type | Notes |
|---|---|---|
| `id` | text, primary key | a UUID |
| `engine_slug` | text, not null | |
| `core_slug` | text, not null, default `''` | |
| `version_id` | text, not null | the activated version's `id` |
| `revision` | integer, not null | the activated version's revision |
| `previous_revision` | integer, null | the version active before; null for the first activation |
| `activated_at` | timestamp (3) with time zone, not null | |
| `activated_by` | text, not null | the email of the admin, or of whoever saved a first version |
| `seq` | integer, generated always as identity | insertion order; breaks ties of `activated_at`. Internal |

Index: (`engine_slug`, `core_slug`), `requirement_activations_scope_idx`.

**Down** (`drizzle/down/<NNNN>_requirements.sql`): drops both tables, with `-- guard: table requirement_activations`
and `-- guard: table engine_requirement_versions`, so a rollback past it with saved lists needs `--allow-data-loss`.

## Repository (`RequirementsRepository`)

| Method | Does |
|---|---|
| `listVersions(scope)` | the list's versions, newest first |
| `findVersion(scope, revision)` | one version, or none |
| `insertNext(row)` | saves the list's next revision (highest + 1, from 1); `ConflictError` when another save took it |
| `listActivations(scope)` | the list's activations, newest first (by `seq`); the first is the active version |
| `insertActivation(row)` | adds an activation |

`scope` is `{ engineSlug, coreSlug }` with `coreSlug` `''` for a game. Records are the table rows (`$inferSelect`,
`seq` left out). The mock keeps the same order rules in memory and starts empty.

## How a list changes

```text
                 save (admin) / import / ZIP file (new rules)
  (no versions) ───────────────────────────────────────────▶ version 1
                                                               │ admin or import: active at once
                                                               │ ZIP: waits
  version N ── save / import / ZIP file (new rules) ──▶ version N+1 (waits)
  any version ── activate (admin) ──▶ active; the log records the version it replaced
  import / ZIP file with the rules of version K ──▶ nothing saved; the answer names version K
```

- The list in use is the active version. A game with no active version uses its built-in draft, if any (only `ftm`).
- A check merges the book's list in use on top of its game's (contract section 6.3).

## Types in code (`requirements.types.ts`)

`Severity`, `Validation`, `ValidationType`, `RuleFilter`, `Rule`, `RequirementSet` (the built-in draft), `SavedSource`,
`ListSource`, `Scope`, `VersionView`, `VersionSummary`, `RequirementList`, `LogEntry`, `CheckItem` (a library item plus
its `segments`, null for non-words), `LibraryItem`, `Status`, `CheckStatus`, `ItemFailure`, `RuleResult`, `Origin`,
`CheckedRule`, `ListRef`, `CheckResult`. In content-items: `RequirementsNotice` and `UploadResult.requirements`.

## FTM's built-in draft (`requirements.sets.ts`)

| Key | Label | Type | Filter | Minimum | Every item | Checks |
|---|---|---|---|---|---|---|
| `letters` | Letters with their sounds | grapheme | none | 32 | yes | audio, blocking |
| `words` | Words for first-letter and spelling levels | word | tag `ftm` | 180 | no | audio, blocking; at most 8 stones, warning |

Note: "POC draft (CLT-129). The counts are examples from Miguel, not what FTM really needs. Praise words and voice-over
audio are left out: the library has no type for them yet (CLT-124)."
