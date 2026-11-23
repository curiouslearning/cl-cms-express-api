# Research: Sort the language list alphabetically (spec 033, CLT-264)

## R0. Facts checked in the code (2026-11-23)

- The order rule exists twice, as two private copies of a code-unit comparison:
  `src/features/v2-format/v2-format.validate.ts` (`compare`, used by `languageOrder`) and
  `src/features/v2-publish/v2-publish.generate.ts` (`compare`, `byIndexOrder`). Nothing else orders index languages.
- `languageOrder` requires a strictly ascending list (name, then code), so two entries that compare equal are refused.
  Duplicate codes also have their own check (`duplicates('/languages', 'code', …)`), wherever the copies are.
- The spec 026 examples (`src/features/v2-format/examples/index.json`) list `arabic` (Arabic) then `spanish`
  (Spanish): the same order under the old and the new rule. The spec 031 golden scenario reproduces them.
- One scenario states the old rule on purpose: `v2-format.writer.feature`, "English names sort in code-unit order, so
  uppercase comes before lowercase" (`zu:Zulu, af:afrikaans` valid). It must flip.
- The rule's text is in: `schema/index.schema.json` (`languages` description), spec 026 (`spec.md` US2 and Key
  Entities, `research.md` R5, `data-model.md`, `contracts/v2-format.md`), spec 031 (`spec.md` Q5 and FR-009,
  `research.md`, `plan.md`, `data-model.md`, `contracts/v2-generate.md`).
- `v2-publish` already imports `v2-format` through its `index.ts`; the reverse import does not exist and must not.

## R1. The comparison

- **Decision**: `new Intl.Collator('en', { sensitivity: 'base' })`, created once at module load, comparing
  `englishName`; when it returns 0, a plain code-unit comparison of `code`.
- **Why**: it is the comparison the ticket names. `sensitivity: 'base'` makes letters that differ only by case or
  accent equal (`a = A = á`). The locale is passed explicitly, so the process locale (`LANG`, `LC_ALL`) plays no part:
  checked with `LC_ALL=tr_TR.UTF-8`, where the default locale becomes `tr-TR` and the result does not change.
- **Checked on Node 22/24 (ICU 77)**: `afrikaans, Arabic, English, Éwé, Ewe, isiZulu, O'odham, Odia, Ōkami, Ol Chiki,
  Old English, Öömrang, Oromo, Twi, Yoruba, Zulu, zulu, Ελληνικά`. `Zulu` = `zulu`, `Éwé` = `Ewe`, a combining accent
  equals the precomposed letter. Spaces and punctuation count (`ignorePunctuation` stays false).
- **Alternatives rejected**:
  - *Normalise (NFD), strip combining marks, lowercase, then code units.* Fully independent of the ICU data, but it
    is a home-made collation: letters that do not decompose (`Ø`, `Ł`, `ß`) and punctuation sort by code unit, away
    from where a reader looks for them.
  - *`compareText` from `@/shared/data/collation`* (root collation, `sensitivity: 'variant'`). Fixed too, but case
    and accents stay distinct there on purpose (no two different texts compare equal); the ticket wants them
    ignored. English has no tailoring of the root collation, so `en` and the shared `und` give the same alphabet.
  - *`localeCompare` without a locale.* Depends on the server's locale: refused by AC2.
  - *`Intl.Collator('en')` with default sensitivity.* Deterministic, but case and accents would still decide between
    names before the code does; the ticket says to ignore them.
- **Determinism**: the result depends on the runtime's ICU data, not on the machine's settings. Node ships full ICU
  since version 13 and the image pins Node 22. The validator and the generator run in the same process with the same
  collator, so they always agree. A scenario fails when the runtime resolves the collator to a locale other than `en`
  (a build with reduced ICU data), so that case is noticed (spec C-002).

## R2. Where the rule lives

- **Decision**: a new file `src/features/v2-format/v2-format.order.ts` exporting
  `compareIndexLanguages(a, b): number` over `Pick<V2IndexLanguage, 'englishName' | 'code'>`, re-exported from the
  feature's `index.ts`. The validator imports it from the file; the generator imports it from `@/features/v2-format`.
- **Why**: the format owns the rule (spec 026 R5), and `v2-publish` already depends on `v2-format`. A separate file
  keeps `v2-format.validate.ts` about validation and `v2-format.paths.ts` about paths.
- **Alternative rejected**: `src/shared/`. The rule is about one field of one format, not shared infrastructure.

## R3. The validator's check

- **Decision**: a language is out of place when `compareIndexLanguages(previous, language) >= 0`. Same issue path
  (`/languages/<i>`) and one message: `languages must be sorted by englishName (ignoring case and accents), then code
  (no duplicates)`.
- **Why**: strict order as today. Two entries with the same name and the same code compare 0 and are refused here,
  and also by the duplicate-code check.
- The existing scenarios match the message with the substring "sorted by englishName, then code"; they are updated to
  the new wording in the same task.

## R4. No drift (AC3)

- The two private comparators are deleted. A scenario sorts shuffled index languages with `compareIndexLanguages` and
  checks the validator accepts the result, and the generator scenarios validate every generated index (they already
  do, through `generateV2Files`). A scenario also reads the generator's source and checks it defines no comparison of
  its own and uses `compareIndexLanguages`.

## R5. Examples and golden test (AC4)

- The example files do not change (R0). The golden scenario keeps passing unchanged; its feature text gains a line
  saying the examples are in the spec 033 order.
- The rule's text changes in the schema description and in the spec 026 documents. In the spec 031 documents the
  old rule is history of a merged feature: each place gets a short note pointing to spec 033 instead of a rewrite.

## R6. Published content

- No migration and no re-publish. An index published with the old order stays valid for devices (readers never run
  the writer checks). The next publish in each environment writes the new order.
