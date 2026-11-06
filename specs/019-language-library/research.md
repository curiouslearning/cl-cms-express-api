# Research: Language library

Decisions D1-D7 come from the orchestrator's task for CLT-121 (to be confirmed with the user at review); R-entries are
this spec's own technical decisions. Open questions are at the end.

## Ticket decisions (CLT-121)

**D1. Shared asset layer = a registry table, not a view.** `library_assets` with one row per asset; F3 audio
versions (CLT-123), F20 review state (CLT-126), usages and snapshots need one FK target. Migration backfills existing
phonemes, graphemes and words, with a down; round-trip passes. *Key stability*: see R1.

**D2. Existing phonics routes stay backward compatible.** The current frontend calls them. Additive only (`gloss`,
`tags`). New syllable and sentence routes mirror them, including `PUT .../audio`.

**D3. Unified read API for the library screen**: per-type list with paging, audio filter, used-by filter; per-type
counts and the latest snapshot id; a detail read with "used by". Usages extend to the new types (R6).

**D4. Snapshots on demand**: POST, editor role, immutable, id `<lang>-<YYYY-MM-DD>.<n>`, each asset's registry id plus
content and audio fingerprint; create, get by id, get latest; CLT-138 calls the same endpoint per build; no daily job.

**D5. Writes use `requireRole(EDITOR_ROLES)`**, as phonics writes.

**D6. Words gain `gloss` and `tags`.** Syllables: text, optional audio, optional ordered composition (R7, Q3).
Sentences: text, optional gloss (the translation), optional audio.

**D7. Out of scope**: CLT-126, CLT-123, CLT-124, F19, CLT-128, CLT-125, spreadsheet import. Not built, not blocked:
the registry id is the FK target they will use; the type column is plain text so `ui` (CLT-124) is additive; audio
versions can later hang off `library_assets.id`.

**Ticket dependency**: CLT-121 is "blocked by CLT-122" (language retired state). Real dependency: only that writes
into a retired language should be refused and the language delete guard may be relaxed for retired languages. Both
go through the `languageExists` port and the guard count wired in `app.ts`; nothing here needs CLT-122 first.

## R1. Registry shares the asset's id; key assigned once, never recomputed

*Decision*: `library_assets.id` = the asset's own id (1:1 by shared primary key). No `asset_id` column on the phonics
tables. The key `<lang>.<type>.<slug>` is stored at first registration and never changes, so editing a word's text
keeps its key (and everything that points at it: snapshots, future audio versions, review state, an MCP tool's
handle). `-2`, `-3` suffixes resolve collisions; a retired row keeps its key (never reused).
*Why*: no change to phonics tables (the previous image keeps working: expand/contract), a single FK target, trivial
backfill. *Rejected*: a nullable `asset_id` on each table (needs every old-image write to backfill later; two ids per
asset); a SQL view (no FK target, no stored key). *Cost*: a key can drift from its text after an edit; the UI shows the
text, the key is an identifier. A rename of a key is not offered (YAGNI).

## R2. The library is its own feature; phonics stays the owner of words, graphemes, phonemes

*Decision*: new `src/features/library/` owns the registry, syllables, sentences, snapshots and the unified read.
Phonics (about 2,300 lines already) keeps words, graphemes and phonemes. Cross-feature needs are ports wired in
`src/app.ts` (constitution I, VII): phonics exports a `phonicsLibrarySource(repository)` read function and takes an
optional `assetEvents` deps hook; apps' `references` port gains `targetApps`; library exports `countForLanguage`.
*Rejected*: syllables and sentences inside phonics (grows the feature further and mixes the unified read, the
snapshots and the registry into it); a SQL join across features (breaks the mock).

## R3. Registration is eager for new rows and self-healing for old ones

*Decision*: syllable and sentence inserts write the registry row in the same repository call (atomic). For
graphemes, phonemes and words, phonics calls `assetEvents.created/deleted` after the write (best effort, errors are
swallowed and logged by the service: the data write already succeeded), and library reads reconcile (data-model.md).
*Why*: eager keeps the FK target present for F3/F20 right after creation; reconcile covers the rolling-deploy window
(old image writing a word) and a failed hook. *Cost*: a read can write (idempotent inserts/updates of registry rows).
*Rejected*: a transaction spanning two repositories (violates the one-repository-per-feature layering; no mock
equivalent); reconcile-only (the FK target may be missing right after a create).

## R4. Unified read computed in the service over one language's rows

*Decision*: the list loads the language's assets of the requested type from the source port and the library
repositories, the registry rows, and (when filtering or showing apps) the live reference targets, then filters,
sorts (locale-aware text, then id; the same comparator everywhere) and pages in memory. Counts are a single pass.
*Why*: both data sources (mock, Postgres) behave identically; a library is bounded to a few thousand rows
(500-1,000 words, hundreds of others); one query per source, no per-row query. *Cost*: O(n) per request; fine at
this scale, revisit with SQL pagination if a language exceeds ~10,000 assets (Complexity Tracking).

## R5. Audio state

Words, syllables, sentences: `linked` iff the row has audio. Grapheme: `linked` iff it has at least one sound and
every sound has audio (a letter whose sounds are all recorded); the summary also exposes `soundsWithAudio` and
`soundsTotal`. Phoneme: derived, `linked` iff some sound using it has audio. The audio belongs to the grapheme-phoneme
correspondence (spec 009), and this keeps that model; no phoneme audio is invented. Q2 asks the user to confirm.

## R6. "Used by"

*Decision*: reuse the existing live-version reference rows through apps' `references` port. Targets per asset: word
-> the word; grapheme -> the grapheme and its sounds (what `graphemeUsages` does); phoneme -> the sounds that use
it; syllable -> the syllable; sentence -> the sentence. A new port method `targetApps()` returns the distinct
`(refType, targetId, appId, appName)` of all live references (one query), used to filter and to show `usedByApps` in
lists; `usages(targets)` is used for the detail. Grouped output: app -> contents -> reference paths (FTM levels are
the path `/Levels/<n>/...` of an FTM content; the content's own name is the grouping).
*Syllable and sentence*: usage rows can only exist when the schema builder allows `syllable`/`sentence` as reference
kinds, which is the apps feature (`REFERENCE_KINDS = grapheme, word, sound`) and the public projection contract
(spec 017 §6): a separate spec. Today their usages are `[]`; the library code is type-agnostic so it lights up when
that spec lands. Q4.

## R7. Syllable composition mirrors word segments (proposed, optional)

`syllable_segments(syllable_id, position, sound_id)` like `word_segments`: ordered sounds (grapheme-phoneme pairs)
of the same language. A syllable "ba" = [sound b/b, sound a/a]. Validation reuses the phonics sound lookup through a
port (`languageSounds`), and deleting a sound, grapheme or phoneme used by a syllable is refused through a phonics
dep `soundInUse`. This is a check-then-act at service level (the word guard is atomic inside the phonics repository);
the race window (a syllable created between the check and the delete) is accepted and documented, and the
presentation tolerates a dangling segment by failing loudly like words do. Isolated in the last phase (T013) so it
can be dropped (Q3).

## R8. Snapshots

*Fingerprints*: content fingerprint = SHA-256 of the canonical JSON of the content inputs (data-model.md). Audio
fingerprint = SHA-256 of the stored bytes read through the object store (not the key or `updatedAt`: keys are
replaced in place, and an `updatedAt` changes when identical bytes are re-uploaded). Reads run with concurrency 8.
For a grapheme: SHA-256 over its sounds' audio hashes in sound order (a sound without audio contributes the empty
string). *Digest* = SHA-256 over the sorted `(assetId, contentFp, audioFp)`. *Dedupe*: when the digest equals the
language's latest snapshot, POST answers 200 with it (no new row): build pipelines may call POST on every build
without producing identical snapshots (Q1). *Id*: UTC date from the injected clock, `n` = count of that day + 1,
retried on a unique violation. *Retention*: items are immutable; deleting assets later retires registry rows only.
*Cost*: reading every audio file at creation (about 1,000 files of tens of KB); acceptable on demand, called out in
the plan's risks. Rejected: storing a hash column on every audio write (changes the phonics media paths and old
rows have none); a daily job (D4).

## R9. Roles, language checks and the language lock

Reads: signed-in. Writes and snapshot create: `requireRole(EDITOR_ROLES)`. A create body's `languageCode` is checked
with `languageExists` (400 on `languageCode`). Postgres writes lock the language row for share like phonics
(`lockLanguageForShare`) so a language delete cannot orphan them; the language delete guard's transaction count adds
the library's rows (`countLibraryRows`).

## R10. Pagination shape

No list endpoint here has paging yet, so this feature defines it: `limit` (1-200, default 50), `offset` (>= 0);
the answer is `{ items, total, limit, offset }`. Existing phonics lists (unpaged arrays) are untouched.

## R11. Media

Syllable and sentence audio reuse the phonics media rules: accepted types, aliases and the 5 MB default limit live in
`phonics.media.ts` (`mediaType`, `DEFAULT_MEDIA_LIMIT`). Importing them from phonics internals is forbidden, so
the tiny shared part (the extension table, `mediaType`) moves to `src/shared/http/media-types.ts` in T006 (phonics
re-imports it, behaviour unchanged); `withFile`, `sendFile` and the multipart helper are shared the same way.
Object keys: `syllables/<id>/audio.<ext>`, `sentences/<id>/audio.<ext>`; `db:reset` clears the new prefixes
(`LIBRARY_OBJECT_PREFIXES`).

## Open questions (recommended answers; defaults used in this spec)

- **Q1 Snapshot dedupe.** POST returns the latest snapshot (200) when nothing changed. Recommended: yes (avoids
  duplicate ids per build). Alternative: always create (D4 read literally); change is one branch in the service.
- **Q2 Audio state of graphemes and phonemes.** Derived from sounds (R5). Alternative: show "n/a" and exclude them from
  the audio filter. Recommended: derived, so recording worklists (CLT-125) can reuse it.
- **Q3 Syllable composition.** Included as optional, last phase. Recommended: keep; drop T013 and `segments` if
  linguists do not want it yet.
- **Q4 Syllable and sentence references in games.** Needs a schema-builder change (spec 017). Recommended: separate
  spec after the first game needs one; usages already work type-agnostically.
- **Q5 Public audio for syllables and sentences.** Not built (YAGNI; nothing can reference them). Recommended: add
  with Q4, mirroring `/api/public/words`.
- **Q6 Language deletion with snapshots.** Snapshots count as "has content", blocking delete until CLT-122
  retirement. Recommended: yes (provenance).
- **Q7 Reads that write (reconcile).** Recommended: keep (idempotent, bounded); alternative is a startup/`db:migrate`
  repair step only.
- **Q8 `gloss` language and `tags` vocabulary.** Free text, no vocabulary or language tag. Recommended: leave free
  until a linguist asks for controlled tags.
