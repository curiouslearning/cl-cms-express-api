# Data model: Publish v2 content and record revisions (spec 032)

## Table `revisions` (migration `0027_revisions`)

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `number` | `integer` | no | Primary key. Highest + 1 at start; the first is 1 (AC2). |
| `state` | `text` | no | `running` \| `published` \| `failed`; check constraint `revisions_state_check`. |
| `started_by` | `text` | no | The editor's email. |
| `started_at` | `timestamp(3) with time zone` (`instant`) | no | Also the files' `publishedAt`. |
| `finished_at` | `instant` | yes | Null while `running`. |
| `files` | `json` | yes | `RevisionFile[]` in write order; null until generated (refused before generation, or still running). |
| `summary` | `json` | yes | `{ languageCount, appCount }`; null unless files were generated. |
| `warnings` | `json` | no | `RevisionWarning[]`, default `[]`. |
| `error` | `json` | yes | `RevisionError` when `failed`, else null. |

Index: `revisions_one_running` — `UNIQUE (state) WHERE state = 'running'` (at most one running publish, AC9).

Down `drizzle/down/0027_revisions.sql`: `-- guard: table revisions` + `DROP TABLE "revisions";` (a rollback past 0027
after any publish needs `--allow-data-loss`; a seeded database has no revisions). Expand-only: the previous image
ignores the new table.

## Types

```ts
// revisions.repository.ts
type RevisionState = 'running' | 'published' | 'failed';              // REVISION_STATES in revisions.types.ts
interface RevisionFile { path: string; json: unknown }                 // json = JSON.parse(generated text)
interface RevisionSummary { languageCount: number; appCount: number }
interface RevisionWarning { code: 'CDN_PURGE_FAILED'; message: string }
interface RevisionError { code: string; message: string; details?: unknown }
type RevisionRecord = typeof revisionsTable.$inferSelect;              // the row, typed json columns

type StartResult =
  | { started: true; revision: RevisionRecord }
  | { started: false; running: Pick<RevisionRecord, 'number' | 'startedBy' | 'startedAt'> };

interface RevisionsRepository {
  /** Atomic: fail stale running rows, refuse while one is running, else insert number = max + 1 as running. */
  start: (input: { startedBy: string; startedAt: Date; staleBefore: Date }) => Promise<StartResult>;
  finish: (number: number, outcome: {
    finishedAt: Date; files: RevisionFile[]; summary: RevisionSummary; warnings: RevisionWarning[];
  }) => Promise<RevisionRecord>;                                       // state 'published'
  fail: (number: number, outcome: {
    finishedAt: Date; error: RevisionError; files: RevisionFile[] | null; summary: RevisionSummary | null;
  }) => Promise<RevisionRecord>;                                       // state 'failed'
  /** The published revision with the highest number. */
  findLive: () => Promise<RevisionRecord | undefined>;
  findByNumber: (number: number) => Promise<RevisionRecord | undefined>; // tests and CLT-220
}
```

Public API types (`revisions.types.ts`):

```ts
interface Revision {
  number: number;
  state: RevisionState;
  startedBy: string;
  startedAt: string;            // ISO 8601
  finishedAt: string | null;
  summary: RevisionSummary | null;
  warnings: RevisionWarning[];
}
interface LiveRevision { live: Revision | null }
interface MissingFile { path: string; langCode: string; appId: string }
```

The stored `files` and `error` are not returned by these two endpoints (`error` reaches the caller as the error
envelope of the failed request).

## Ports of the service

```ts
interface RevisionsServiceDeps {
  repository: RevisionsRepository;
  contentObjects: Pick<ObjectStore, 'exists' | 'putBytes'>;   // repos.contentObjects (server-configured, AC12)
  purger: CdnPurger;                                          // src/shared/cdn/cdn-purger.ts
  loadSnapshot: (meta: { revision: number; publishedAt: string }) => Promise<V2Snapshot>;
  now: () => Date;
  validator?: V2Validator;                                    // default createV2Validator(), compiled once
}

// src/shared/cdn/cdn-purger.ts
interface CdnPurger { purge: (paths: readonly string[]) => Promise<void> }
const createNoopCdnPurger = (): CdnPurger => ({ purge: async () => {} });
```

## Mock and fixtures

- `createMockRevisionsRepository(seed = revisionsFixtures())`: a `Map<number, RevisionRecord>`; `revisionsFixtures()`
  returns `[]` (no revision in a fresh environment). Copies on the way in and out (json columns are cloned).
- No `seedRevisions` (nothing to seed); `revisionsTable` is added to `src/shared/db/schema.ts`.
