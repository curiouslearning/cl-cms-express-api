# Data Model: Language asset sets (API)

## Stored: file sizes (migration `0028_library_file_sizes`)

Five nullable `integer` columns, each next to the file key it describes. Written with the key when a file is stored,
`null` when it is removed, and `null` for files stored before this migration.

| Table | Column | The file |
|---|---|---|
| `graphemes` | `image_bytes` | a letter's picture (`image_key`) |
| `grapheme_sounds` | `audio_bytes` | a letter sound's recording (`audio_key`) |
| `words` | `audio_bytes` | a word's recording |
| `syllables` | `audio_bytes` | a syllable's recording |
| `sentences` | `audio_bytes` | a sentence's recording |

The record types (`GraphemeRecord`, `SoundRecord`, `WordRecord`, `SyllableRecord`, `SentenceRecord`) are the tables'
rows, so they gain the fields; the update patches (`GraphemePatch`, `SoundPatch`, `WordPatch`, `TextAssetPatch`) can
set them. The down file drops the columns, guarded (`-- guard: column …`) so `db:rollback` refuses to drop stored sizes
without `--allow-data-loss`. Nothing else is stored: the sets themselves live only in the published files (and their
revisions).

## In memory

| Type | Where | Fields |
|---|---|---|
| `FileBytes` | `src/shared/data/file-bytes.ts` | `bytes` (of the files with a known size), `unknown` (how many files have none) |
| Source item `files` | phonics' and the library's sources | a letter: picture + its sounds; a word, syllable or sentence: its recording; a phoneme: none |
| `OpenedLibrary` | library read service | `list(query)`, `files()` (by key), `wordSegments()` (by word id) |
| `MatchedItem` | requirements | `id`, `key` |
| `AssetCheck` | requirements | CLT-129's `CheckResult`, each rule with `matched: MatchedItem[]` |
| `CheckReader` | requirements | `list(query)`, `wordSegments()` |
| `LanguageAsset` | language-assets | `key`, `type` (library type), `size` (number or null) |
| `SizeEstimate` | language-assets | `bytes`, `unknownSizes`, `note` |
| `RuleAssetCheck` | language-assets | `key`, `label`, `assetType`, `needed`, `matching`, `passing`, `short`, `status`, `note`, `failing` (`key`, `text`, `failed`) |
| `AppAssetCheck` | language-assets | `appId`, `engine`, `book`, `title`, `status` (CLT-129's, or `check-failed`), `message`, `rules` |
| `LanguageAssetSet` | language-assets | `langCode`, `assets`, `estimate`, `apps` (what Publish works out) |
| `LanguageAssets` | language-assets | `LanguageAssetSet` + `published` (the route's answer) |

## In the v2 language file

`V2LanguageAsset` (`src/features/v2-format/v2-format.types.ts`, `$defs/asset` in `language.schema.json`):
`key` (string, at least 1 character), `type` (`grapheme`, `phoneme`, `syllable`, `word`, `sentence`: the library's
`ASSET_TYPES`), `size` (integer ≥ 0, or null). `V2LanguageFile.assets?` is optional, after `apps`, sorted by key, each
key once. `V2SnapshotLanguage.assets?` carries a set into the generator.
