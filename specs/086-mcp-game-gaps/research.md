# Research: MCP: what core data a game is missing for a language

## R1. Build on the requirements check, not a new computation

- Decision: call `RequirementsService.check(scope, language)` and derive the gaps from its rules.
- Rationale: the issue asks for no new rule; the REST check (R-27) already answers `short` and failing items, so the
  tool agrees with it by construction.
- Alternatives: `checkAssets` (matched ids, internal port for language assets): more data, not needed for gaps.

## R2. "Activity library data": the language's app entry

- Decision: an `appOf(language, appKey)` port returning the spec 029 app entry, wired in `src/app.ts` with a closure
  over the language apps builder (built after the requirements registration, as the activity library's `appOf`).
- Rationale: tells whether the game is on and visible in the language and what blocks it; no cross-feature import.
- Alternatives: the activity library's own tier read (needs a whole library build); language assets' `checkOne`
  (repeats the requirements check on the asset set, which depends on #72).

## R3. Images and sounds

- Decision: report the rule asset types (grapheme, phoneme, syllable, word, sentence) and missing recordings
  (`audioRequired` failures) as missing sounds; say that no rule checks images.
- Rationale: the requirements schema has no image check; inventing one is a requirements change.

## R4. Result size

- Decision: leave out complete rules; at most `maxItemsPerRule` (default 50, 1 to 200) failing items per rule, with
  `failingTotal` and `failingTruncated`.
- Rationale: as other read tools bound their lists; a large library can fail hundreds of items.

## R5. Issue #72

- Decision: do not touch the asset-set rule; the description and catalogue entry say results depend on it.
