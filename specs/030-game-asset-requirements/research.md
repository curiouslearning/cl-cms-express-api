# Research: Game asset requirements (API)

Decisions behind [spec.md](spec.md), each settled while CLT-129 was built (2026-11-12 to 2026-11-18) and kept as built.
"Finding N" is from the overseer's review of the first version (2026-11-16); "#N" and "N…" from the Fable assessment
(`CLT-129-F26.fable-assessment.md`, 2026-11-17); "D…" from Miguel's decisions; "A…" from the ticket's open points.

## R1 · Mirror app schema versions (D3)

- **Decision**: versions and activations in two insert-only tables, as `app_schema_versions` and
  `app_schema_activations` (spec 017): a version is never changed; the latest activation per list is the active
  version; saves use optimistic concurrency (`baseRevision`); the log is both tables, newest first.
- **Rationale**: the team knows the model, and D3 asks for exactly it.
- **Alternatives**: an `active` flag on the version row (loses the history of activations; two writes to switch).

## R2 · One table for game and book lists

- **Decision**: one versions table keyed by `(engine_slug, core_slug, revision)`, with `core_slug = ''` for a game's
  list; no foreign keys.
- **Rationale**: a book's list has the same shape and lifecycle as its game's (D2). The rest of the API has no foreign
  keys (spec 008); the service checks that the game and the book exist.
- **Alternatives**: a nullable `core_slug` (a unique key over a nullable column needs `NULLS NOT DISTINCT` or a partial
  index); separate tables (twice the code for one behaviour).

## R3 · Only a list's first version activates itself (D3, finding 5)

- **Decision**: revision 1 activates itself when saved by an admin or imported by hand. Any later version waits, even
  when nothing is active; a ZIP's version never activates itself (PIN A6).
- **Rationale**: "the first version activates automatically" (D3). The first version activated any save made while nothing
  was active, so an admin's save on top of a ZIP's unapproved version went live unseen (finding 5). Anyone who can
  upload can bring a ZIP's file in, so it must wait for an admin.

## R4 · "The same" means equal to any version (#13, finding 12)

- **Decision**: an imported or uploaded file whose rules equal any version of the list (same rules, same order, as
  JSON; note ignored) saves nothing and names that version.
- **Rationale**: builds that alternate between two lists would otherwise pile up copies, and break open builders with
  conflicts.
- **Alternatives**: compare with the latest version only (the first version's answer, finding 12); a stored fingerprint
  (better, Known limitations 4).

## R5 · A ZIP's file is read before the ZIP is stored (finding 7)

- **Decision**: the upload service calls `readPackage` after the ZIP is prepared and before `putFile`; the save step
  runs after the upload is recorded.
- **Rationale**: the local object store renames the temporary file when it can, so reading after the store found
  nothing. Saving after the record keeps "the version from this upload" tied to an upload that exists.

## R6 · Size limits on a ZIP's file (finding 1)

- **Decision**: refuse when the ZIP's own fields say more than 1 MB unpacked or 64 kB packed, and when more than 1 MB
  comes out. The file is found by name, at the root or one folder down, and only it is unpacked.
- **Rationale**: the overseer inflated a 300 MB entry from a 300 kB ZIP: 0.8 seconds with the API frozen. A real file
  is a few kilobytes. A ZIP can understate the unpacked size, so the packed size bounds the work as well.
- **Alternatives**: unpack with a cap on what comes out (better; Known limitations 5).

## R7 · The upload says what became of the file (finding 9)

- **Decision**: `UploadResult.requirements`: `none`, `saved`/`unchanged` with the revision, `invalid`/`error` with the
  reason; null for language packs and replays. The upload never fails because of the file.
- **Rationale**: nobody saw the outcome before; a developer's broken file was only in the server log.

## R8 · What a rule counts (D5, D6; A1 to A4)

- **Decision**: matching = library items of the type that pass the filter; passing = those that fail no blocking check;
  needed = `minCount`, or with `allMustPass` the larger of it and matching; short = needed − passing. Rule status:
  short → blocking; any failing item → warnings; else complete. Overall: the worst.
- **Rationale**: one number per rule that any consumer can read (A2, A3), with the failing items listed so editors know
  what to fix. A shortfall has no items to name.

## R9 · Every matching item must pass (#2)

- **Decision**: `allMustPass` on a rule; `minCount` stays a number and is a floor.
- **Rationale**: FTM's letters differ per language (11 in Thai to 465 in Nepali), so one fixed number can't fit. "All"
  as a minimum would make an empty library pass, and a field that is sometimes a number and sometimes a word is harder
  to check.

## R10 · Text length counts what a reader sees (finding 13)

- **Decision**: `maxTextLength` counts grapheme clusters (`Intl.Segmenter`, granularity `grapheme`).
- **Rationale**: Hindi "पुस्तकालय" is 9 code points but 5 characters as a reader sees them; code points failed it at 8.

## R11 · Stones are a separate words-only check (PIN #5)

- **Decision**: `maxStones` counts a word's segments, which the FTM loader fills with FTM's stones. A word not split
  yet (0 segments) fails.
- **Rationale**: stones match neither code points (10 languages differ) nor grapheme clusters (8 differ); Spanish
  "ella" is 3 stones and 4 characters. Only the library's segments count them. A word with no segments can't be known
  to fit.

## R12 · Audio is the library's own state (#4, A4, N6)

- **Decision**: `audioRequired` passes when the library's audio state is `linked`: a letter when every one of its
  sounds is recorded, a sound when a letter's use of it is, any other item when its own recording is.
- **Rationale**: one rule, owned by the library (`phonics.library-source.ts`), instead of a second copy here.

## R13 · Filters with the library's own limits (finding 6, N4, finding 2)

- **Decision**: a tag only on word rules, normalised as the library does (NFC, trimmed, 1 to 40 characters); "used by"
  `any`, `none` or the id of an app that exists. An app deleted after the save makes its rule match nothing, with a
  note.
- **Rationale**: the library filters tags on words only, so a tag elsewhere was silently ignored; the first version accepted
  values the library refuses; a deleted app made the library refuse the whole check for everyone.

## R14 · At most one of each check; empty lists (N5, N9)

- **Decision**: a check type at most once per rule; a game's list needs at least one rule; a book's may be empty and
  changes nothing.
- **Rationale**: two lists that mean the same must compare the same (R4); an empty game list would make every language
  complete.

## R15 · "No list" is an answer (finding 15)

- **Decision**: a check with no list in use answers 200 `status: "no-requirements"`; unknown game, book and language
  stay 404, and the language is checked even when there is no list.
- **Rationale**: "no list" is the normal state for every game but FTM. CLT-130 will check every game in a manifest,
  where "no list" must never read as complete, nor as "unknown language".

## R16 · A book's rule says whether it replaces (#15)

- **Decision**: each checked rule carries `replaces`: true for a book rule that took the place of the game's rule with
  the same key.
- **Rationale**: a book rule with the same key silently changes the game's meaning for that book; the results must
  show it where people look.

## R17 · FTM's built-in draft (#16)

- **Decision**: FTM's list is in code (`requirements.sets.ts`) and used until FTM has an active version.
- **Rationale**: deployed databases are never seeded (only migrations run on the VM), so seed data would leave FTM with
  no list there. Its numbers are guesses (PIN #1).
