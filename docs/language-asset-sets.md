# Language asset sets: for game developers

Part of the developer spec (CLT-131 serves it later; until then it lives here). It explains the `assets` field in each
published language file, how the CMS fills it, and what it means for language packs (lang ZIPs). Ticket: CLT-130
(F25). Behaviour in detail: `specs/033-language-asset-sets/contracts/language-asset-sets-contract.md`.

## What a language file now lists

Each published `static/v2/languages/<code>.json` may carry, after `apps`, the language's **asset set**: the
language-library items the language's apps use.

```json
"assets": [
  { "key": "spanish.grapheme.a", "type": "grapheme", "size": 21480 },
  { "key": "spanish.word.casa", "type": "word", "size": null }
]
```

| Field | Meaning |
|---|---|
| `key` | The library's stable key, `<language>.<type>.<slug>`. It never changes and is never reused |
| `type` | The library type: `grapheme` (a letter or letter group, with its sounds), `phoneme`, `syllable`, `word` or `sentence` |
| `size` | Bytes of the item's stored files: a letter's picture plus all its sound recordings; a word's, syllable's or sentence's recording. `0` when it has none yet; `null` when a size isn't known |

The list is sorted by key, each key once. The field is optional and the format stays `schemaVersion: 2`; readers
ignore fields they don't know. **In the first 2.0 release it is informational**: it gives no download paths, and
devices keep loading language content from the lang ZIP (PIN P1).

## How the CMS fills it

An item is listed when one of two sources uses it:

1. **The requirements lists of the apps Publish ships** (CLT-129): for each of the language's visible apps (on, with no
   problem in its Apps tab: the engine's record and pack, valid engine settings, the book's pack, an icon, and its
   chosen packs ready), every library item that a rule of its game's or book's list matches is listed, whether or not
   it passes the rule's checks. Declare the list in the CMS's requirements builder, or ship it in your engine or book
   ZIP as `asset-requirements.json` (format: `specs/030-game-asset-requirements/contracts/`). A game without a list
   adds nothing.
2. **Content documents** (the schema-builder apps): every letter, syllable, word and sentence a live content document
   of the language points at, whichever app the document belongs to and whether or not Publish ships it. A reference
   to one sound of a letter lists the whole letter.

Content documents can point only at letters, sounds, syllables, words and sentences (syllables and sentences since
Git Issue #114), so phonemes are listed only when a requirements rule matches them.

## The check

The CMS also checks each published app: what its list needs against what the language's library has, with the items
that fail (no recording, too long, too many stones). See it in the CMS (Content versions → Asset requirements →
Language assets) or at `GET /api/languages/{code}/assets`. **The check never stops a publish**: a language can be
published while its check is blocking.

## What can move out of lang ZIPs

Once devices download the listed assets (after the first 2.0 release), language content that has a library type no
longer needs to be in the lang ZIP:

- letters' pictures and their sound recordings;
- words', syllables' and sentences' recordings.

Until then, **keep shipping them in the lang ZIP**: library files have no place in the content bucket yet, and devices
don't read the list.

What can't move, even then:

- audio the library has no type for, such as Feed The Monster's feedback audio (`FeedbackAudios`) and other audio
  (`OtherAudios`) (CLT-124): it stays in the lang ZIP, and the CMS's size estimate doesn't count it;
- anything that isn't language content (your game's code, art and engine files): it belongs in the engine pack.

## Sizes and the estimate

The CMS estimates each language's download as the sum of the listed sizes. Files stored before the CMS kept sizes show
as unknown until they are stored again; the estimate counts them as unknown rather than guessing.
