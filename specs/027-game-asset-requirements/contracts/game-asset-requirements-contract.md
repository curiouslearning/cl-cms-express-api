# Contract: game asset requirements (CLT-129, F26)

**Status**: Draft, written on 2026-11-18 from the CLT-129 code on branch `clt-129` in both repos. It describes
exactly what that code does. Every open product question keeps the code's current answer and is listed in
[Open questions](#open-questions-pin) with its PIN.

**Shared by**: `cl-cms-express-api` spec `027-game-asset-requirements` and `cl-cms-react-app` spec
`018-game-asset-requirements`. The two copies are identical; change both together.

**Base path**: `/api/requirements`. Every route needs a signed-in user (401 otherwise). Request and response bodies are
JSON (request bodies at most 100 kB). Errors use the API's envelope `{ "error": { "code", "message", "details?" } }`.

## 1. Words used here

| Word | Meaning |
|---|---|
| Game | An engine (D1), by its slug. Requirements belong to the game (D2) |
| Book | A core of a game with a core level (D1), by its slug. A book counts once it has been uploaded (it has a row in the API's `cores` table) |
| List | The requirements of a game, or of one book. A book's list changes its game's list (section 6) |
| Version | One saved state of a list. Numbered 1, 2, 3 … per list; never changed once saved |
| Active version | The one version of a list that checks use. At most one per list |
| Library item | An item of a language's library: `grapheme` (letter), `phoneme` (sound), `syllable`, `word`, `sentence` |

## 2. Routes

The same routes serve a game's list and a book's list. `{scope}` is `{engine}` for a game, or
`{engine}/cores/{book}` for a book. Slugs in the path are 1 to 64 characters after trimming.

| Method and path | Who | Success | Errors |
|---|---|---|---|
| `GET /api/requirements/{scope}` | any signed-in user | 200 `RequirementList`: the list in use | 404 when the scope has no list in use |
| `POST /api/requirements/{scope}` | admin | 201 `Version`: the saved version | 400, 404 unknown game or book, 409 |
| `GET /api/requirements/{scope}/versions` | any signed-in user | 200 `{ "versions": VersionSummary[] }`, newest first | 404 unknown game or book |
| `GET /api/requirements/{scope}/versions/{revision}` | any signed-in user | 200 `Version` | 400 when `revision` isn't a whole number of 1 or more, 404 no such version |
| `POST /api/requirements/{scope}/versions/{revision}/activate` | admin | 200 `Version` (now active) | 400, 404 no such version |
| `GET /api/requirements/{scope}/log` | any signed-in user | 200 `{ "entries": LogEntry[] }`, newest first | 404 unknown game or book |
| `GET /api/requirements/{scope}/check?language={code}` | any signed-in user | 200 `CheckResult` | 400 no language, 404 unknown game, book or language |
| `POST /api/requirements/{scope}/dry-run` | admin | 200 `CheckResult` | 400, 404 unknown game, book or language |
| `POST /api/requirements/{scope}/import` | admin | 201 `ImportResult` (saved) or 200 `ImportResult` (the same rules as a version) | 400, 404 unknown game or book |

A non-admin calling an admin route gets 403. Engine and core ZIP uploads (`POST /api/content-items`) also read a
requirements file (section 8).

## 3. Resources

Dates are ISO 8601 strings. `coreSlug` is `null` for a game's list.

```ts
type AssetType = 'grapheme' | 'phoneme' | 'syllable' | 'word' | 'sentence'
type Severity = 'blocking' | 'warning'

/** The check catalogue (D5, plus `maxStones`). At most one of each type per rule. */
type Validation =
  | { type: 'audioRequired'; severity: Severity }
  | { type: 'maxTextLength'; severity: Severity; max: number } // 1 to 1000
  | { type: 'maxStones'; severity: Severity; max: number }     // 1 to 100; word rules only

interface RuleFilter {
  tag?: string    // word rules only; NFC, trimmed, 1 to 40 characters
  usedBy?: string // 'any', 'none' or an app id (UUID) of an app that exists
}

interface Rule {
  key: string              // 1 to 64 of a-z, 0-9 and '-', not starting with '-'; unique in a list
  label: string            // 1 to 200 characters after trimming
  assetType: AssetType
  filter: RuleFilter       // {} when left out
  minCount: number         // whole number, 0 to 100000
  allMustPass?: true       // left out when false
  validations: Validation[] // 0 to 20; [] when left out
}

type SavedSource = 'admin' | 'import' | 'package'
type ListSource = SavedSource | 'built-in' | 'dry-run'

interface RequirementList {   // GET /{scope}
  engineSlug: string; coreSlug: string | null
  revision: number | null     // null for the built-in draft
  source: ListSource          // 'built-in' for the built-in draft
  note: string
  rules: Rule[]
  savedAt: string | null      // null for the built-in draft
  savedBy: string | null
}

interface Version {
  engineSlug: string; coreSlug: string | null
  revision: number
  note: string
  rules: Rule[]
  source: SavedSource
  active: boolean
  savedAt: string
  savedBy: string             // the email of whoever saved, imported or uploaded it
}

type VersionSummary = Omit<Version, 'rules'> & { ruleCount: number }

type LogEntry =
  | { action: 'saved'; at: string; by: string; revision: number; source: SavedSource; note: string }
  | { action: 'activated'; at: string; by: string; revision: number; previousRevision: number | null }

type ImportResult = Version & { created: boolean } // created false: the rules equal this version's; nothing saved
```

### Check result

```ts
type RuleStatus = 'complete' | 'warnings' | 'blocking'
type CheckStatus = RuleStatus | 'no-requirements'

interface ListRef { revision: number | null; source: ListSource }

interface ItemFailure {
  id: string; key: string; text: string
  /** Each check the item fails. `measured`: characters (maxTextLength), stones (maxStones; 0 = not split yet), null (audio). */
  failed: { type: Validation['type']; severity: Severity; measured: number | null }[]
}

interface CheckedRule {
  key: string; label: string; assetType: AssetType
  needed: number        // minCount; with allMustPass, the larger of minCount and matching
  allMustPass: boolean
  matching: number      // library items of the rule's type that match its filter
  passing: number       // matching items that fail no blocking check
  short: number         // needed - passing, never below 0
  status: RuleStatus
  failures: ItemFailure[] // matching items that fail at least one check, blocking or warning
  origin: 'engine' | 'core' // the game's list or the book's
  replaces: boolean     // a book rule that took the place of the game rule with the same key
  note: string | null   // set when the rule's "used by" app no longer exists
}

interface CheckResult {
  engineSlug: string; coreSlug: string | null
  languageCode: string
  engineList: ListRef | null // the game's list in use; null when it has none
  coreList: ListRef | null   // the book's list in use; always null for a game's check
  status: CheckStatus
  rules: CheckedRule[]
}
```

### Request bodies

```ts
// POST /{scope}
interface SaveBody {
  note?: string                // trimmed, at most 2000 characters; '' when left out
  rules: Rule[]                // at most 100
  baseRevision?: number | null // the latest version the editor started from (null: none). Checked when present
}

// POST /{scope}/dry-run
interface DryRunBody { language: string; rules: Rule[] }

// POST /{scope}/import: the requirements file itself (section 7)
```

Unknown fields are refused (400) in rules, filters, checks and the save and dry-run bodies.

## 4. Refusals (400)

Checked on save, import, a ZIP's file and dry run. Messages as the API sends them:

| Case | Message | Where |
|---|---|---|
| A key with other characters | `Use lower-case letters, digits and dashes` | `rules.N.key` |
| Two rules with one key | `Rule key "<key>" is used twice` | `rules.N.key` |
| A tag on a rule that isn't about words | `A tag filter is for words only` | `rules.N.filter.tag` |
| A tag over 40 characters | `A tag has at most 40 characters` | `rules.N.filter.tag` |
| A "used by" that isn't `any`, `none` or an app id | `Used by takes "any", "none" or an app id` | `rules.N.filter.usedBy` |
| A "used by" app that doesn't exist | `Unknown app "<id>" in "used by"` | `rules.N.filter.usedBy` |
| A stones check on a rule that isn't about words | `The stones check is for words only` | `rules.N.validations.M` |
| The same check twice on one rule | `The <type> check is used more than once` | `rules.N.validations.M` |
| A game's list with no rules | `A game's list needs at least one rule` | `rules` |
| An empty language (check, dry run); a missing one is refused too | `Language is required` | `language` |

Schema failures answer `VALIDATION_ERROR` with the message `Request validation failed` and the issues in `details`.
The service's own refusals (key used twice, unknown app, empty game list) answer `VALIDATION_ERROR` with their message
and `details` `[{ path, message }]`. A book's list may be empty: it changes nothing.

## 5. Versions and activation (D3)

- A save adds a version: the list's highest revision plus 1, starting at 1. An import or a ZIP's file adds one the
  same way, unless its rules equal a saved version's (sections 7 and 8). Versions are never changed or deleted.
- **Only a list's very first version activates itself**: revision 1, saved by an admin or imported by hand, when no
  version is active. Every later version waits until an admin activates it, even when nothing is active.
- **A version from a ZIP never activates itself**, not even a list's first (PIN A6).
- Activating writes a log entry with the version active before (`previousRevision`, null for the first). Activating
  the active version again changes nothing and logs nothing. An admin can activate any version, older ones included.
- A save with `baseRevision` is refused when another version was saved since: 409, code
  `REQUIREMENTS_REVISION_CONFLICT`, message `The list changed since you started (its latest version is now <N or
  none>); reload and try again`, `details` `{ "latestRevision": number | null }`. A save without `baseRevision` is not
  checked (PIN).
- Two saves that take the same revision at the same moment: the second gets 409 `CONFLICT`, `Another version was saved
  at the same moment; try again`.
- The log lists every save and activation, newest first. At the same instant, an activation is listed before the save
  it activates.
- **The list in use** (`GET /{scope}`, and what a check uses): the active version. A game with no active version uses
  its built-in draft, if it has one; only `ftm` has one (PIN #16). A book with no active version has none.

## 6. Checking a language (D6)

1. The game must exist, and the book too when one is given (404 `Unknown engine "<engine>"`, `Unknown book "<book>"
   for engine "<engine>"`). The language must exist (404 `Unknown language "<code>"`), even when there is nothing to
   check.
2. **No list**: when neither the game nor the book has a list in use, the answer is 200 with `status:
   "no-requirements"`, `engineList` and `coreList` null, and no rules. It is an answer, not an error (PIN: D6 names
   only the other three statuses).
3. **A book's list on top of its game's (D2)**: the game's rules keep their order; a book rule with the same key
   takes that rule's place (`origin: "core"`, `replaces: true`); the book's other rules follow (`origin: "core"`,
   `replaces: false`). A book can't remove a game rule (PIN A7). A book's list on a game with no list is checked on
   its own.
4. **Each rule** counts every library item of its type in the language that matches its filter (`tag`, `usedBy`).
   A rule whose "used by" app was deleted since matches nothing, and its `note` reads `App "<id>" in "used by" no
   longer exists, so no item matches`.
5. **Each check on an item:**
   - `audioRequired` passes when the library says the item has audio: a letter when every one of its sounds is
     recorded, a sound when a letter's use of it is, any other item when its own recording is (PIN A4, N6);
   - `maxTextLength` passes when the text has at most `max` characters as a reader sees them (grapheme clusters:
     Hindi "पुस्तकालय" is 5). `measured` is that count;
   - `maxStones` passes when the word is split into 1 to `max` stones (the library's segments). A word not split
     yet (0) fails. `measured` is the count.
6. An item **passes** when it fails no blocking check. `needed` is the rule's `minCount`, or, with `allMustPass`, the
   larger of `minCount` and `matching`. `short` is `needed − passing`, never below 0.
7. **Rule status**: `blocking` when `short > 0`; else `warnings` when any item fails any check; else `complete`.
   **Overall status**: the worst rule status (`complete` < `warnings` < `blocking`); a list with no rules is
   `complete`.
8. **Dry run** checks an unsaved list and stores nothing. For a game, the unsaved rules are its list (`engineList`
   `{ revision: null, source: "dry-run" }`). For a book, the game's list in use plus the unsaved rules as the book's.

## 7. The requirements file (D4, D10)

```json
{ "formatVersion": 1, "note": "What changed", "rules": [ /* Rule, as in section 3 */ ] }
```

- `formatVersion` must be `1`. `note` is optional (trimmed, at most 2000 characters). Unknown top-level fields are
  ignored; unknown fields inside a rule are refused.
- **Import by hand** (`POST /{scope}/import`): the file is the request body (so at most 100 kB). When its rules equal
  those of any saved version of the list (same rules, same order; the note doesn't count), nothing is saved: 200 with
  that version and `created: false`. Otherwise it is saved with source `import` (201, `created: true`); a list's first
  version activates itself (section 5).

## 8. A requirements file in an engine or core ZIP (D4)

- An engine or core upload (`POST /api/content-items`, kind `engine` or `core`) may carry `asset-requirements.json` at
  the ZIP's root or one folder down. When there is more than one, the shallowest is used. Language packs are never
  read.
- The file is read **before the ZIP is stored**, while the upload is still in its temporary file. Only that one entry
  is unpacked. It is refused as too large when the ZIP says it unpacks to more than 1 MB or takes more than 64 kB
  packed, or when more than 1 MB comes out.
- Once the upload is recorded, the file is checked as in section 4 and compared with every version of the list (as in
  section 7). A new one is saved as a version with source `package`, which **never activates itself**. The list is
  the game's for an engine ZIP, and the book's for a core ZIP.
- The upload never fails because of the file. Its answer gains `requirements`:

```ts
type RequirementsNotice =
  | { outcome: 'none' }                                    // no file in the ZIP
  | { outcome: 'saved' | 'unchanged'; revision: number }   // saved as, or the same as, this version
  | { outcome: 'invalid' | 'error'; message: string }      // refused (why), or the save failed (why)

interface UploadResult { item: ContentItem; autoAddedTo: string | null; deduped: boolean; requirements: RequirementsNotice | null }
```

- `requirements` is null for a language pack and for a replayed upload (same `Idempotency-Key`). A refused file's
  `message` names where it failed, for example `rules.0.minCount: Too small: expected number to be >=0`, with up to
  three problems joined by `; `. `invalid` and `error` are also logged as warnings.

## Open questions (PIN)

Each keeps the code's current answer until stakeholders decide. The number is the pin's in CLT-129's test notes, or the open
point's in the ticket's decisions (D) and assessment (A).

| Question | Current answer |
|---|---|
| Were Miguel's decisions D1-D11 confirmed (2026-11-09)? | Built on them as written |
| #1 FTM's real numbers | The built-in draft's numbers are guesses: letters at least 32, words 180, at most 8 stones a word |
| #2 "Every letter of the language" (A2) | `allMustPass` on a rule; `minCount` stays a floor |
| #3 Which words are FTM's | Words tagged `ftm` |
| #4 When a letter has audio (A4) | The library's own audio state (section 6.5) |
| #5 Words "used by" a game | Not possible: "used by" names an app |
| #6 Image required (A5) | Skipped: only letters have images |
| #7 The minimum count in two places (A1) | On the rule; being short is always blocking |
| #8 What needed, passing and short mean (A2, A3) | As in section 6; a shortfall is a number, only existing items are listed |
| #11 What a book can do (A7) | Replace or add rules, not remove; a book list on a game with no list is checked alone |
| #12 Can a ZIP's version activate itself (A6) | Never |
| #13 "The same" as a version | Same rules in the same order as any version; the note doesn't count |
| #14 The file's format and owner (D10, A12) | Section 7; CLT-131 owns it |
| #15 Rule keys | Section 3's pattern, unique in a list |
| #16 The built-in FTM draft | Used until FTM has an active version |
| #17 Readiness percentage (A10) | Skipped |
| #18 Return the matched items (A9) | Skipped: counts and failing items only |
| #21 How big a requirements file may be | 1 MB, and 64 kB packed |
| #22 When a ZIP's version counts as waiting (screens) | Newer than the active version, or nothing active |
| N11 Per-language needs | One list per game for every language |
| Stored per game version (ticket) vs D7 | Versions belong to the list, independent of ZIP versions (D7) |
| Who writes the lists for existing games | Only FTM has a (built-in) list |
| Requirements over MCP (ticket) vs D11 | Not here (D11: CLT-159) |
| Does `blocking` stop publishing | No: inform only |
| `no-requirements` as a fourth overall status | As in section 6.2 |
| `baseRevision` optional on save | Optional; a save without it is not checked |
