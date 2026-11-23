# Research: Language asset sets (API)

Decisions taken while CLT-130 was built (2026-11-23), with what was weighed. Product questions still open are PINs in
the contract.

## R1. Visible apps only, from the same builder Publish uses

- **Decision**: the set and the check use the spec 029 builder's `visible` apps; Publish and the route share one
  builder instance.
- **Why**: AC4 and CLT-129 D17: the check must use exactly what Publish ships.
- **Rejected**: a separate list of apps per language (it would drift from Publish).

## R2. A rule adds every item it matches

- **Decision**: matched = the items of the rule's type that match its filter, passing or not.
- **Why**: a letter missing its recording is still used by the game; the check names it. Dropping it would hide what
  needs recording.
- **Rejected**: only passing items (the set would shrink silently as recordings go missing).

## R3. Keys, not ids; a sound counts as its letter

- **Decision**: the set and the file use the library's stable keys (CLT-129 D16). A content reference to one sound of a
  letter adds the letter, because sounds have no key (`library_assets` has no row per sound) (PIN P9).
- **Rejected**: a key per sound (a registry change outside this ticket).

## R4. Content references through the library's "used by any app"

- **Decision**: the letters and words that a live content document of the language points at, from the library's own
  list (`usedBy: 'any'`), which already maps a sound reference to its letter.
- **Why**: content documents aren't linked to games (PIN P2), so they count for the language as a whole.

## R5. Sizes stored with each file

- **Decision**: a nullable integer column next to each file's key, written from the store's answer when the file is
  stored, cleared when it is removed. Older files stay `null`: counted, never guessed (PIN P3).
- **Rejected**: reading sizes from storage at Publish (the CMS's `ObjectStore` port has no size lookup, only a full
  read; GCS does keep each object's size in its metadata, so a one-off fill command is possible later); a separate
  sizes table keyed by storage key (a second write that can fall out of step).

## R6. Read the library once per language

- **Decision**: the library's read service can `open` a language: it reads every source, the live registry rows and
  the app index once, and answers lists, files and word segments from memory. CLT-129's check accepts that copy
  (`checkAssets`' optional reader); its HTTP answers keep their own reads.
- **Why**: review finding #3: about six full library reads per language before, one after. Locally, the route went from
  about 48 ms to 21 ms.
- **Rejected**: memoizing each list call (still one read per distinct query); changing CLT-129's HTTP check (outside
  this ticket).

## R7. Informs only, also at Publish

- **Decision**: a check that answers an API error becomes `check-failed`; at Publish, any error while working out a
  language's set leaves that file without `assets` and is logged; the set never joins `MISSING_FILES`; the generator
  sorts the set itself, so an unsorted set can't make the writer refuse a file.
- **Why**: AC3 and CLT-129 D18 (review findings #1, #7, #9).
- **Rejected**: blocking Publish on a blocking check (the old F13 promotion guard, replaced by the 2026-11-17 revision).

## R8. An optional field at the top of the language file

- **Decision**: `assets: [{ key, type, size }]` after `apps`, in `$defs/asset`, sorted by key; `schemaVersion` stays 2.
  The drift test learns optional fields, and the writer checks order and duplicates (PIN P6).
- **Rejected**: a per-app list (the same letter would be listed for every app); download paths (PIN P1).

## R9. The route next to the languages feature

- **Decision**: `GET /api/languages/{code}/assets`, mounted at `/api/languages` as a second router (the languages
  feature's own routes are unchanged), for anyone signed in (PIN P8). The OpenAPI entry is written with the route,
  because the contract test fails on a mounted route the document doesn't describe.

## R10. `published` on the route

- **Decision**: the route says whether Publish ships the language, with the generator's own rule (Active and at least
  one visible app), so nobody mistakes a draft language's set for a published file (review finding #8).
