# Feature Specification: Sort the language list alphabetically (ignore case and accents)

**Feature Branch**: `feature/033-v2-language-order`

**Created**: 2026-11-23

**Status**: Draft. Decision "sort alphabetically" taken by Miguel on 2026-11-20 (in the ticket). One open product
question for Miguel (English or native name) that does not block this ticket: the ticket assumes the English name.

**Jira**: [CLT-264](https://curiouslearning.atlassian.net/browse/CLT-264) (manifest v2, epic
[CLT-198](https://curiouslearning.atlassian.net/browse/CLT-198))

**Input**: CLT-264 "[CMS] Manifest v2 · API · Sort the language list alphabetically (ignore case and accents)". Changes
one rule of [CLT-202](https://curiouslearning.atlassian.net/browse/CLT-202) (spec 026: the v2 format and its validator)
that [CLT-207](https://curiouslearning.atlassian.net/browse/CLT-207) (spec 031: the generator) follows. Both are merged.
The question was raised in spec 031 (Q5, "Language order on devices").

## Overview

Devices read `static/v2/index.json` to show the list of languages. The list is in the order the CMS publishes it.

Today that order compares names character code by character code. Every capital letter comes before every lowercase
letter, and every accented letter comes after both. So a language named "isiZulu" or "Éwé" is listed after "Zulu",
at the very end, where nobody looks for it.

This feature changes the order to the one a person expects from an alphabetical list: by English name, where case and
accents make no difference. "Éwé" is listed with the E names and "isiZulu" with the I names. The language code still
decides between two languages with the same name.

The rule is stated once and used by both sides: the check that refuses a badly ordered index (spec 026) and the
function that produces the index (spec 031). They cannot disagree.

**Result for learners and parents**: the language list in the app is in alphabetical order, whatever the spelling of
the name.

## Words used in this spec

- **Index**: `static/v2/index.json`, the list of published languages (spec 026).
- **English name**: the index field `englishName` of a language (the CMS field "language in English").
- **Same name**: two English names that differ only by case or accents ("Zulu" and "zulu"; "Ewe" and "Éwé").
- **Order rule**: how two index languages are compared: by English name ignoring case and accents, then by code.
- **Validator**: the spec 026 check every v2 file passes before it is published.
- **Generator**: the spec 031 function that produces the v2 files.

## Clarifications

### Session 2026-11-23

- Q: Which name gives the order, the English or the native one? → A: the English name, as the ticket assumes. The
  question stays open for Miguel in the ticket; switching later changes one field in the order rule and no file format.
- Q: Do the spec 026 example files change? → A: no. They list Arabic then Spanish, which is the same order under the
  old and the new rule. The rule's text and its worked examples in the spec 026 and 031 documents change, and new
  scenarios cover the names that move.
- Q: What happens to an index that was published with the old order? → A: nothing. It stays as it is until the next
  publish, which writes the index in the new order. Devices accept any order.
- Q: Does the comparison depend on the server's language settings? → A: no. It is fixed to English alphabetical rules.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The language list is in alphabetical order (Priority: P1)

As a parent choosing a language in the app, I want the languages in alphabetical order whatever their spelling, so that
I find mine where I expect it.

**Why this priority**: it is the whole purpose of the ticket: today some languages are listed at the end.

**Independent Test**: generate the v2 files for languages whose English names mix case and accents and read the order
of the index.

**Acceptance Scenarios**:

1. **Given** published languages named "Zulu", "isiZulu", "afrikaans" and "English", **When** the v2 files are
   generated, **Then** the index lists them as afrikaans, English, isiZulu, Zulu.
2. **Given** published languages named "Zulu", "Éwé", "Öömrang", "Oromo" and "English", **When** the v2 files are
   generated, **Then** the index lists them as English, Éwé, Öömrang, Oromo, Zulu.
3. **Given** two published languages with the same English name "Twin" and the codes `b` and `a`, **When** the v2
   files are generated, **Then** `a` is listed before `b`.
4. **Given** two published languages named "Zulu" (code `zu-b`) and "zulu" (code `zu-a`), **When** the v2 files are
   generated, **Then** `zu-a` is listed before `zu-b`: names that differ only by case are the same name.
5. **Given** the same languages in any input order, **When** the v2 files are generated, **Then** the output is
   byte-identical, and the language files are produced in the index order.
6. **Given** the spec 026 examples (Arabic, Spanish), **When** they are regenerated, **Then** they are reproduced byte
   for byte, as before.

---

### User Story 2 - A badly ordered index is never published (Priority: P1)

As the team that runs the CMS, I want the format check to refuse an index that is not in the new order, so that a
mistake in a writer is found before devices see it.

**Why this priority**: the validator is the safety net of the format; if it kept the old rule, the generator's new
output would be refused and nothing could be published.

**Independent Test**: validate hand-written indexes in the old and the new order.

**Acceptance Scenarios**:

1. **Given** an index listing "afrikaans" then "Zulu", **When** validated, **Then** it is valid; **Given** "Zulu" then
   "afrikaans", **Then** it is refused at the second language with the message that names the order rule.
2. **Given** an index listing "English", "Éwé", "Zulu", **When** validated, **Then** it is valid; **Given** "English",
   "Zulu", "Éwé", **Then** it is refused at the third language.
3. **Given** an index listing "Odia", "Öömrang", "Oromo", **When** validated, **Then** it is valid.
4. **Given** two languages with the same English name, **When** they are in code order, **Then** the index is valid;
   **When** they are not, **Then** it is refused.
5. **Given** two languages whose English names differ only by case or accents, **When** they are in code order,
   **Then** the index is valid; **When** they are not, **Then** it is refused.
6. **Given** an index refused for its order, **Then** the issue has the same shape as today: the position of the first
   language that is out of place, and one message.

---

### User Story 3 - One rule, used by the check and by the generator (Priority: P2)

As a developer, I want the order rule in one place, so that the validator and the generator cannot drift apart.

**Why this priority**: two copies of the rule exist today; the day they differ, publishing fails for every language.

**Independent Test**: sort a list with the shared rule and check that the validator accepts it and the generator
produces it.

**Acceptance Scenarios**:

1. **Given** any list of index languages sorted with the shared order rule, **When** validated, **Then** the order is
   accepted.
2. **Given** the generator's output for languages with mixed case, accents and equal names, **When** validated,
   **Then** it is valid.
3. **Given** the server runs with another language setting (for example Turkish), **When** names are compared,
   **Then** the result is the same as with English settings.

### Edge Cases

- A name written with a combining accent (E followed by a separate acute accent) and the same name written with one
  accented letter are the same name.
- Spaces and punctuation still count: "Ol Chiki" is listed before "Old English", and "O'odham" before "Odia".
- Names in another script (for example Greek) are listed after the Latin names, in their own alphabetical order.
- A language code listed twice is still refused by its own check, wherever the copies are.
- An index with no language or one language is always in order.
- An index already published in the old order is not rewritten until the next publish.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001** (AC1): The index's `languages[]` MUST be ordered by `englishName`, ignoring case and accents, then by
  `code`.
- **FR-002** (AC1): Two English names that differ only by case or accents MUST be treated as the same name; the code
  decides their order.
- **FR-003** (AC1): The code tie-break MUST stay a plain character comparison (codes are lowercase slugs).
- **FR-004** (AC2): The order MUST be the same on every machine: it MUST use fixed English alphabetical rules and MUST
  NOT depend on the server's language settings.
- **FR-005** (AC3): The order rule MUST exist once, in the v2 format feature, and the validator and the generator MUST
  both use it.
- **FR-006** (AC3): The validator MUST refuse an index whose `languages[]` is not strictly in that order, reporting
  the first language out of place at `/languages/<i>`, with one message that names the rule.
- **FR-007** (AC3): Every index the generator returns MUST pass the validator.
- **FR-008** (AC4): The order rule and its worked examples in the spec 026 and spec 031 documents, and the description
  in the index schema, MUST state the new rule. The spec 031 golden test MUST still reproduce the spec 026 examples.
- **FR-009** (AC5): Automated tests MUST cover mixed case, accented first letters (É, Ö) and two languages with the
  same English name, for the order rule, the validator and the generator.
- **FR-010**: The file format MUST NOT change: same fields, same schema version, same paths. No route, database or
  migration change.

### Constraints (technical)

- **C-001**: The comparison is the platform's English collation with base sensitivity, created once with the locale
  fixed to `en`. Base sensitivity ignores case and accents, and also width variants, ligatures and invisible
  characters ("ß" and "ss" are the same name); such names are ordered by code like any other same name.
- **C-002**: A test fails if the runtime cannot provide the English collation (so a build without it is noticed).

### Key Entities

- **Index language**: one entry of the index: `code`, `name`, `nativeName`, `englishName`, `script`, `direction`,
  `appCount` (spec 026). Unchanged.
- **Order rule**: a comparison of two index languages, used to sort and to check.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In a published index, no language whose name starts with a lowercase or accented letter is listed after
  "Zulu" unless it belongs there alphabetically.
- **SC-002**: 100% of the indexes the generator produces pass the validator, including with mixed case, accents and
  equal names.
- **SC-003**: The same languages give the same index on a developer's machine, in the test pipeline and on the server.
- **SC-004**: The order rule is defined in exactly one place in the code.
- **SC-005**: The existing published examples are reproduced byte for byte.

## Assumptions

- The order uses the English name, not the native name (the ticket's own assumption; open question for Miguel).
- The spec 026 example files keep their content: their order is the same under both rules.
- An editor-set language order (planned in spec 026) is out of scope and would replace this rule later.
- The device does not need to re-sort; if it does, that is the parent app's ticket.
- Nothing is re-published by this change: the new order appears at the next publish of each environment.
- English alphabetical rules can change slightly between versions of the runtime's language data, for rare characters.
  The validator and the generator always run in the same process, so they always agree; the names in use (Latin
  letters with accents) are stable.
