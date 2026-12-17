# Research: New reference kinds

## R1. Who projects a syllable or sentence?

Decision: the library feature (`library.projection.ts`), through the same port shape phonics uses; `src/app.ts` splits
the references by kind and merges the two maps. Rationale: the rows and their audio keys live in the library; the
apps feature must not import it (Principle I). Alternative rejected: phonics reading library tables (cross-feature
internals).

## R2. Projection shape

Decision: `{ type, id, text, audioUrl }`, audio URL origin-relative for the fingerprint and made absolute with the
public base, as for words. Gloss not projected (the word projection carries none). Recorded in spec.md.

## R3. Locking

Decision: `lockLibraryReferenceTargets(tx, targets)` selects the referenced syllable and sentence rows `FOR SHARE` in
id order and returns the `type:id` keys found; the mock checks existence (the mock serialises through the shared
language lock). `repositories.ts` runs the phonics lock, then the library lock, and unions the keys. The library's
delete already locks its row `FOR UPDATE` before counting references, so delete and save serialise.

## R4. Public audio

Decision: one router factory in the library (`GET /:id/audio`), mounted at `/api/public/syllables` and
`/api/public/sentences` with `anyOrigin` and `Cache-Control: no-cache`; bytes from the existing `TextAssetMedia.audio`
(404 when unknown or without audio), a strong ETag from the bytes (shared `sendPublicFile`). Params `z.uuid()` → 400.

## R5. Canonical order and reserved definitions

Decision: append (`syllable`, `sentence`; `cms-syllable`, `cms-sentence`). Existing schemas compile unchanged; the
spec 017 contract (merged) and ftm-cms's byte test over the four existing definitions stay valid.

## R6. Already in place

Usages (`/api/{syllables,sentences}/:id/usages`, library detail `usedBy`, `library_get_asset_usages`) and the
`REFERENCED` delete guard query references by `{ type, id }` with `type` `syllable`/`sentence` already; only the
write path refused such references (kind unknown, lock filtered them out). Tests make them observable.
