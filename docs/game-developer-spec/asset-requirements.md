---
id: asset-requirements
title: Game asset requirements reference (asset-requirements.json)
version: 1.0
updated: 2026-12-02
---

# Game asset requirements reference

**Version 1.0 · 2026-12-02** · Companion to the **Curious Learning game developer specification**
(`game-developer-spec`, section 9) · Public copy: `GET /api/public/developer-spec/asset-requirements` · MCP tool:
`developer_spec_get` with `{ "id": "asset-requirements" }`

A game's **asset requirements** say what a language's library in the CMS must contain before the game is ready in that
language: for example "every letter, each with a recording" or "at least 180 words tagged `ftm`, each split into at
most 8 stones". The CMS checks each language against them and shows Curious Learning staff what is missing. A check
**informs; it never blocks a Publish**.

This document defines the file a game ships them in, `asset-requirements.json`, and how it is checked. Key words
**MUST** / **MUST NOT** as in the main specification.

## 1. Where the file goes

- Name: exactly `asset-requirements.json`.
- In the **engine** ZIP, at the root or one folder down. When there is more than one, the shallowest is used.
- A Layout B game MAY also put one in a **core** (book) ZIP: it applies to that unit only (section 5).
- Language ZIPs are never read.
- At most **1 MB** unpacked and **64 kB** compressed in the ZIP.
- Leave it out if your game has no requirements: the check then answers `no-requirements`.

## 2. Format

```json
{
  "formatVersion": 1,
  "note": "What changed in this version",
  "rules": [ /* Rule, section 3 */ ]
}
```

| Field | Rule |
|---|---|
| `formatVersion` | MUST be `1` |
| `note` | Optional; trimmed; at most 2,000 characters. Shown to staff as the version's note |
| `rules` | At most 100 rules |

Unknown top-level fields are ignored. Unknown fields inside a rule (or its filter or validations) are refused.

## 3. Rule

| Field | Type | Rule |
|---|---|---|
| `key` | string | 1 to 64 characters of `a`–`z`, `0`–`9` and `-`, not starting with `-`; unique in the file. A core's rule with the same key replaces the engine's (section 5) |
| `label` | string | 1 to 200 characters after trimming; what staff read |
| `assetType` | string | `grapheme` (letter), `phoneme` (sound), `syllable`, `word` or `sentence` |
| `filter` | object | Optional (default `{}`): which items of that type count. Section 3.1 |
| `minCount` | integer | 0 to 100,000: how many passing items are needed |
| `allMustPass` | boolean | Optional: every matching item must pass (then the need is the larger of `minCount` and the number of matching items) |
| `validations` | array | Optional (default `[]`), at most 20, at most one of each type: the checks each item must pass. Section 3.2 |

### 3.1 Filter

| Field | Rule |
|---|---|
| `tag` | **Word rules only.** Only words with this tag count (Unicode NFC, trimmed, 1 to 40 characters), e.g. `"ftm"` |
| `usedBy` | `"any"` (items some gameplay data document uses), `"none"` (items none uses) or the id (UUID) of one schema app: items that app's documents use. Mostly for CMS admins; leave it out in a shipped file unless Curious Learning gives you an app id |

### 3.2 Validations

| `type` | Extra field | Passes when |
|---|---|---|
| `audioRequired` | none | The item has its recording. A letter: every one of its sounds is recorded. A sound: a letter's use of it is recorded |
| `maxTextLength` | `max`: 1 to 1,000 | The text has at most `max` characters **as a reader sees them** (grapheme clusters: Hindi "पुस्तकालय" counts 5) |
| `maxStones` | `max`: 1 to 100 | **Word rules only.** The word is split into 1 to `max` stones (its segments in the library). A word not split yet fails |

Each validation has `severity`: `blocking` or `warning`. An item **passes** when it fails no `blocking` validation;
`warning` failures are reported but don't stop it counting.

## 4. Example

```json
{
  "formatVersion": 1,
  "note": "Feed The Monster v3",
  "rules": [
    {
      "key": "letters",
      "label": "Every letter of the language, with audio",
      "assetType": "grapheme",
      "minCount": 32,
      "allMustPass": true,
      "validations": [{ "type": "audioRequired", "severity": "blocking" }]
    },
    {
      "key": "words",
      "label": "FTM words",
      "assetType": "word",
      "filter": { "tag": "ftm" },
      "minCount": 180,
      "validations": [
        { "type": "audioRequired", "severity": "blocking" },
        { "type": "maxStones", "severity": "warning", "max": 8 },
        { "type": "maxTextLength", "severity": "warning", "max": 12 }
      ]
    }
  ]
}
```

The numbers are illustrations, not Feed The Monster's real needs.

## 5. A core's file (Layout B)

A core ZIP's rules sit on top of its engine's for that unit: the engine's rules keep their order; a core rule with the
same `key` takes that rule's place; the core's other rules follow. A core cannot remove an engine rule. A core's
file on an engine with no requirements is checked on its own.

## 6. What happens at upload

- The upload never fails because of this file. The upload's answer has `requirements`:

| `outcome` | Meaning |
|---|---|
| `none` | No file in the ZIP |
| `saved` | Saved as a new version; `revision` is its number |
| `unchanged` | Same rules, in the same order, as an existing version (`revision`); nothing saved. The note doesn't count |
| `invalid` | Refused; `message` names where, e.g. `rules.0.minCount: Too small: expected number to be >=0` (up to three problems) |
| `error` | The save failed; `message` says why. Upload again later |

- Versions are numbered 1, 2, 3… per list (the engine's, or one core's) and never change.
- **A version from a ZIP is not active until a CMS admin activates it.** Checks use the active version. Until your
  engine has an active version, its check answers `no-requirements` (Feed The Monster alone has a built-in draft list).
- Admins can also save, import, dry-run and activate lists in the CMS; an MCP token never does that.

## 7. Checking a language

- MCP: `requirements_get` `{ engineSlug, coreSlug? }` (the list in force) and `requirements_check`
  `{ engineSlug, coreSlug?, language }`; any token.
- REST (signed in): `GET /api/requirements/<engine>` and `GET /api/requirements/<engine>/check?language=<code>`; for a
  core, `…/<engine>/cores/<core>` and `…/<engine>/cores/<core>/check?language=<code>`.

The check counts, for each rule, the language's library items of its type that match the filter; checks each one; and
answers per rule `needed`, `matching`, `passing`, `short` (`needed − passing`, never below 0), `status` and the
`failures` (each failing item and what failed). Rule status: `blocking` when `short > 0`; else `warnings` when any item
fails any validation; else `complete`. The overall `status` is the worst rule's (`complete` < `warnings` < `blocking`),
or `no-requirements` when neither the engine nor the core has a list in force.

## 8. Maintaining this document

Owned by Curious Learning engineering, versioned like the main specification (its section 15). The CMS code that
reads the file (the requirements feature of the CMS API) and this document change together.

## Changelog

- **1.0 — 2026-12-02** — First version (CLT-131), from the format the CMS has read since CLT-129 (`formatVersion` 1).
