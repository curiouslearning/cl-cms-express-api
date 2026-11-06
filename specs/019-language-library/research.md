# Research: Language library

Decisions D1-D7 come from the orchestrator's task for CLT-121; **review decisions (RD1-RD5) are the user's, taken at
review** and override anything earlier. R-entries are this spec's technical decisions.

## Ticket decisions (CLT-121)

**D1. Shared asset layer = a registry table, not a view.** `library_assets`, one row per asset (F3 audio versions
CLT-123, F20 review state CLT-126, usages and snapshots need one FK target). Key stability: R1.
**D2.** Existing phonics routes stay backward compatible (additive only). New syllable and sentence routes mirror them.
**D3.** Unified read API for the library screen (list with paging, audio and used-by filters, counts, latest snapshot
id, detail with "used by").
**D4.** Snapshots on demand: POST, editor role, immutable, id `<lang>-<YYYY-MM-DD>.<n>`; CLT-138 calls the same endpoint.
**D5.** Writes use `requireRole(EDITOR_ROLES)`.
**D6.** Words gain `gloss` and `tags`; sentences have text, `gloss`, audio; syllables have text and audio.
**D7. Out of scope (separate tickets, unchanged)**: review state / assign for review (CLT-126), audio versions /
replace-audio history (CLT-123), UI text (CLT-124), AI check (F19), MCP tools (CLT-128), recording worklist (CLT-125),
spreadsheet import.
**Ticket dependency**: blocked by CLT-122 (language "retired" state). Real dependency: only that writes into a retired
language should be refused; that goes through the `languageExists` port wired in `app.ts`. Nothing here needs it first.

## Review decisions

- **RD1 Everything transactional; no backfill, no reconcile.** Every create, update or delete of a grapheme, phoneme,
  word, syllable or sentence writes or retires its `library_assets` row in the same database transaction (R3). The mock
  is equally all-or-nothing, proved by a rollback-on-failure contract scenario. Migration 0017 creates the table only;
  the seed registers rows through the same path; existing databases are caught up by `db register-library` (T025; the product owner chose this over a reset;
  the only deployed environment is `test`). The rolling-deploy gap (the old image writes no registry rows) is an accepted test-only risk.
  Delete guards (referenced, in-use, language-has-content) are atomic (R6a).
- **RD2 Snapshots**: one transaction (read, then insert) (R8); audio fingerprint from storage metadata, no downloads;
  dedupe yes (unchanged returns 200 with the latest); the POST body gains `unchanged: boolean`.
- **RD3 Syllable composition dropped** (former US5, T013, `syllable_segments`, `soundInUse`): not built until asked.
  Syllables are text + optional audio. Adding it later is additive (a table and a `segments` field).
- **RD4 Frontend contract additions**: `pronunciation` (G1), unknown app id in `usedBy` is 400 (G9), writes are
  reflected immediately (G4), `audioUrl` and cookie sessions (G2, R12), phoneme delete (G8, R6b); `unchanged` (G5).
- **RD5** Out of scope stays exactly D7.

## R1. Registry shares the asset's id; key assigned once

`library_assets.id` = the asset's own id (1:1 by shared key); no column on the asset tables. The key
`<lang>.<type>.<slug>` is stored at creation and never changes when the text is edited; `-2`, `-3` resolve collisions;
a retired row keeps its key reserved. Rejected: a nullable `asset_id` on each table; a SQL view (no stored key, no FK
target). Cost: a key can drift from its text after an edit; the UI shows the text, the key is an identifier. No key
rename is offered.

## R2. The library is its own feature; phonics keeps words, graphemes, phonemes

New `src/features/library/` owns the registry, syllables, sentences, snapshots and the unified read. Phonics keeps its
tables. Cross-feature needs are ports wired in `src/app.ts` / `src/shared/data/repositories.ts` (constitution I, VII).

## R3. Transactional registration without importing phonics internals (RD1)

**Problem**: the registry row must commit or roll back with the asset row, but phonics and library are separate features
(no cross-feature internals, no cross-repository transaction).
**Decision**: a transaction-scoped **registry writer port**, the same pattern the languages repository already uses
(`createPostgresLanguagesRepository(db, { countReferences: (tx, code) => ... })`):
1. `src/shared/data/asset-registry.ts` (generic types, no business logic) defines `AssetType`, `RegistryEntry` and
   `AssetRegistryWriter<Tx>` with `register`, `touch`, `retire` (data-model.md).
2. The library feature implements it (`createPostgresRegistryWriter()` with `Tx` = the Drizzle transaction;
   `createMockRegistry()` for mocks) and exports it from its `index.ts`.
3. `src/shared/data/repositories.ts` (the existing aggregator) builds the writer and passes it as a factory option to
   `createPostgresPhonicsRepository(db, { lockLanguage, registry })` and `createMockPhonicsRepository({ registry })`.
   Phonics imports only the shared interface, never library code.
4. Inside each phonics repository write (`insert/update/delete` of grapheme, phoneme, word, and sound/segment/audio
   writes that change a grapheme's or word's fingerprints) the repository runs its existing transaction, then calls
   `registry.register/touch/retire(tx, ...)` before commit. The asset write goes first, so `taken`/`missing`/`in-use`
   outcomes return before any registry write; any thrown error rolls both back.
5. The library's own syllable and sentence repository calls the writer directly in its own transaction.
6. **Mock atomicity**: a mock write runs through `atomic(body)`: the body receives a `MockUnit`; mutations of the asset
   map and of the mock registry each register an undo on the unit; if the body throws (including the registry writer
   throwing), the undos run in reverse and the error is rethrown, so the result is all or nothing. Mock writes that
   span features (delete guards, R6a) run under the repositories' shared keyed lock (`createKeyedLock`, already used
   for the language lock). `repositories.ts` wires one `MockUnit` factory and one registry store for all mocks.
7. **Proof**: each repository contract (`phonics.repository.feature`, `library.repository.feature`) gets
   "rollback on failure" scenarios, run on both implementations through a registry wrapper that performs the real write
   and then throws (`failAfter: register | touch | retire`): the asset tables and the registry are unchanged afterwards.
   `library.repository.feature` also proves a taken text leaves no registry row.
**Seed**: `seedPhonics(db, registry)` and `seedLibrary(db, registry)` insert in a transaction and call
`registry.register` for each row (idempotent on id), so `db:seed` twice changes nothing. The mock repositories register
their fixtures when they are created.
**Not transactional (cannot be)**: object-store files. Uploads keep the existing order (store the file, link in the
transaction carrying the new key and fingerprint, delete the replaced file); a failure leaves an orphan object that no
row points to and nothing serves.

## R4. Unified read computed in the service over one language's rows

The list loads the language's assets of the requested type from the phonics source port and the library repositories,
the registry rows, and (for used-by) the live reference targets; then filters, sorts (locale-aware text then id) and
pages in memory. Counts are one pass. Both data sources behave identically; one language holds a few thousand assets at
most. Reads do not write. An asset that has no registry row (the test-only old-image risk) makes the read fail loudly
(500, logged with the asset id) rather than hide the asset: the cure is reset and re-seed.

## R5. Audio state

Word, syllable, sentence: `linked` iff the row has audio. Grapheme: `linked` iff it has at least one sound and every
sound has audio. Phoneme: derived, `linked` iff at least one sound using it has audio (audio belongs to the
grapheme-phoneme correspondence, spec 009; no phoneme audio is invented).

## R6. "Used by" and its atomic guard

Targets per asset: word -> the word; grapheme -> the grapheme and its sounds; phoneme -> the sounds that use it;
syllable -> the syllable; sentence -> the sentence. New apps port methods: `targetApps()` (distinct
`(refType, targetId, appId, appName)` of live references, one query: filter and `usedByApps`), `appExists(id)` (G9),
and the transaction-scoped `countIn(tx, targets)` (R6a). The detail uses the existing `usages(targets)`.
Syllable and sentence usages are `[]` until the schema builder allows them as reference kinds (apps feature, spec 017:
a separate spec); the library code is type-agnostic.

**R6a. Atomic delete guard (RD1).** Today the phonics service checks references and then deletes (check-then-act).
New: the repository's delete runs in one transaction: lock the asset row `FOR UPDATE` (a grapheme: also its sounds, in id
order, after the language lock), call the apps-provided `countIn(tx, targets)`, return outcome `{ referenced: n }`
(service maps it to 409 `REFERENCED`), else check in-use, delete and retire. The writer of references closes the race:
the apps repository, in the transaction that stores a content version's references, calls the phonics-provided
`lockReferenceTargets(tx, refs)` (`SELECT ... FOR SHARE` on the referenced word, grapheme and sound rows, ids sorted);
a target gone by then fails the save with the existing `REFERENCE_NOT_FOUND` issue. Both are factory options wired in
`repositories.ts` (same pattern as R3). Every code path that stores references (content create, content save, the
start-up reference sync) goes through that one repository method. Mocks: both sides under the shared keyed lock.
Syllable and sentence deletes use `countIn` the same way (always 0 today). The language-has-content guard already is
atomic (language row `FOR UPDATE` against every write's `FOR SHARE`); the library counts its syllables, sentences and
snapshots in that transaction and removes the language's registry rows in it.

**R6b. Phoneme delete (G8).** A phoneme is never a reference kind. Its delete is refused (409) while any sound uses it;
a sound referenced by content cannot be deleted (409 `REFERENCED`), hence a phoneme whose sound a content references
cannot be deleted either. Confirmed; no new rule, and the library detail's `usedBy` for a phoneme shows exactly those
references.

## R7. Pronunciation (G1)

`LibraryAssetSummary.pronunciation: string | null`. Word: each segment's phoneme `ipa`, falling back to its `label`,
joined by a single space (`"k i t a b u"`); null for a word with no segments. Phoneme: its `ipa`, else null. Grapheme,
syllable, sentence: null (no source exists; syllables have no composition). The phonics source computes it.

## R8. Snapshots in one transaction; fingerprints from stored metadata (RD2)

**Registry-backed**: because every asset write keeps its registry row's `text`, `content_fingerprint` and
`audio_fingerprint` current inside the write's transaction (data-model.md), a snapshot needs no cross-feature read:
one transaction (1) takes `pg_advisory_xact_lock(hashtext('library-snapshot:' || language))` and the language row
`FOR SHARE`, (2) selects the language's live registry rows in one statement (a consistent read, because each asset
write commits with its row), (3) computes the digest and compares it with the latest snapshot's, returning that one with
`unchanged: true` when equal, (4) otherwise computes `day` and `n = max(n)+1` (race-free under the lock) and inserts the
snapshot and its items. All or nothing. Mock: the same steps under the keyed lock with a `MockUnit`.
**Audio fingerprint**: from object metadata at upload time. `ObjectStore.putFile/putBytes` return `{ size, checksum }`
(T001): the GCS driver returns the object's `md5Hash` from the upload response (`md5:<hex>`, no extra read); the memory
and local stores compute `sha256:<hex>` from the bytes they are already storing at that moment (a fallback because they
have no server-side checksum; it is part of the single write, never a later download). The file fingerprint is SHA-256
of `audio|key|contentType|size|checksum`. No bounded-concurrency hashing exists any more, so that risk is gone.
Replacing a file with identical bytes yields the same fingerprint only if key, type, size and checksum all match
(they do: keys are per asset), so a snapshot dedupes.
**Dedupe**: yes. **Id**: UTC day from the injected clock. **Retention**: immutable; deleting assets only retires rows.

## R9. Roles, language checks and the language lock

Reads: signed-in. Writes and snapshot create: `requireRole(EDITOR_ROLES)`. `languageCode` in a body is checked with
`languageExists` (400 on `languageCode`). Postgres writes lock the language row `FOR SHARE` (`lockLanguageForShare`).

## R10. Pagination shape

`limit` (1-200, default 50), `offset` (>= 0); `{ items, total, limit, offset }`. Existing phonics lists stay arrays.

## R11. Media

Syllable and sentence audio reuse the phonics media rules. The generic parts (`mediaType`, extension tables,
`DEFAULT_MEDIA_LIMIT`, the multipart `withFile`, `sendFile`) move to `src/shared/http/media-types.ts` in T009 (phonics
re-imports them; behaviour unchanged). Keys: `syllables/<id>/audio.<ext>`, `sentences/<id>/audio.<ext>`;
`db:reset` clears them (`LIBRARY_OBJECT_PREFIXES`).

## R12. `audioUrl` and cookie sessions (G2)

`audioUrl` is a stable, relative API path (`/api/words/{id}/audio`, `/api/syllables/{id}/audio`, ...), not a signed or
expiring URL; it is the same path every time for the same asset (the bytes change in place, with `Cache-Control:
private, no-cache` so the browser revalidates). The cookie session authenticates it: an `<audio src>` or
`fetch(url, { credentials: 'include' })` request carries the session cookie.
Caveats, from the code (`session.routes.ts`: cookie `HttpOnly; SameSite=Lax; Secure` in production; `cors.ts`: an
allow-list of origins with credentials):
- **Same site** (app and API share a registrable domain, e.g. `cms.example.org` and `api.example.org`, or one origin
  behind a proxy): `<audio src>` works, the cookie is sent.
- **Cross site** (for example two separate `*.run.app` hosts, which are different sites because `run.app` is a public
  suffix): a `SameSite=Lax` cookie is not sent on a cross-site subresource request, so `<audio src=...>` gets 401. Needed:
  the frontend `fetch`es with `credentials: 'include'` (allowed when its origin is in the API's CORS allow-list), and
  plays the result through a blob URL; no API change. Alternatively, serve both on one registrable domain. A cookie
  change (`SameSite=None`) is not recommended (CSRF surface) and not planned.
- Words and grapheme sounds also have credential-free public URLs (`publicAudioUrl`, spec 011) that work from any
  origin; syllables and sentences have none (Q5), so in a cross-site test environment they need the blob approach.

## Open questions (recommended answers; defaults used in this spec)

- **Q1 Snapshot dedupe**: DECIDED yes (RD2).
- **Q2 Audio state of graphemes and phonemes**: derived from sounds (R5). Alternative: "n/a". Recommended: derived.
- **Q3 Syllable composition**: DECIDED, dropped until asked (RD3).
- **Q4 Syllable and sentence references in games**: needs a schema-builder change (spec 017); separate spec.
- **Q5 Public audio for syllables and sentences**: not built; add with Q4.
- **Q6 Language deletion with snapshots**: snapshots block it until CLT-122 retirement. Recommended: yes.
- **Q7**: removed (no reconcile).
- **Q8 `gloss` language and `tags` vocabulary**: free text. Recommended: leave free.
- **Q9 Test environment topology** (new): is the test CMS app on the same site as the API? Decides whether `<audio src>`
  works (R12); the blob approach works in both cases.
