# Data model: Generate the v2 files (spec 031)

No tables. All types are in-process.

## Input: `V2Snapshot` (`v2-publish.types.ts`)

```ts
import type { LanguageAppList } from '@/features/language-apps';
import type { Language } from '@/features/languages';

/** The language fields the generator reads. A `LanguageRecord` row fits as it is. */
export type V2SnapshotLanguageFields = Pick<
  Language,
  'code' | 'status' | 'displayName' | 'displayNameNative' | 'languageInEnglishName' | 'script' | 'direction'
>;

export interface V2SnapshotLanguage {
  language: V2SnapshotLanguageFields;
  /** The spec 029 builder's list for this language; `apps.langCode` must equal `language.code`. */
  apps: LanguageAppList;
}

export interface V2Snapshot {
  /** The revision being published (>= 1); T7 allocates it. */
  revision: number;
  /** ISO 8601 UTC with `Z`, e.g. `2026-11-20T09:30:00.000Z`. */
  publishedAt: string;
  /** Every language T7 loaded, any status, any order. */
  languages: readonly V2SnapshotLanguage[];
}
```

## Output: `V2Files`

```ts
/** Bucket path → compact JSON text. Order: language files in index order, then `static/v2/index.json`. */
export type V2Files = ReadonlyMap<string, string>;
```

## Error: `V2GenerateError` (`v2-publish.errors.ts`)

```ts
export class V2GenerateError extends Error {
  readonly file: string;                 // bucket path, e.g. 'static/v2/languages/es.json'
  readonly issues: readonly V2Issue[];   // { path: JSON Pointer, message } from v2-format
  // name = 'V2GenerateError'; message = `Invalid v2 file <file>: <path> <message>[; <path> <message>…]`
}
```

## Field mapping

### Language → `V2IndexLanguage` (only published languages)

| Source (`V2SnapshotLanguageFields`) | v2 field | Note |
| --- | --- | --- |
| `code` | `code` | |
| `displayName` | `name` | |
| `displayNameNative` | `nativeName` | empty → schema error (Q4) |
| `languageInEnglishName` | `englishName` | sort key |
| `script` | `script` | |
| `direction` | `direction` | |
| count of visible apps | `appCount` | ≥ 1 by construction |
| `status` | — | `active` → may publish; `draft`/`retired` → never |

### Visible `LanguageApp` → `V2App`

| Source | v2 field | Note |
| --- | --- | --- |
| `appId` | `id` | builder used `appId()` from v2-format |
| `engineSlug` | `engine` | |
| `bookSlug` | `book` | null for two-tier |
| `title` | `title` | override already applied |
| `engine.url` | `url` | template already filled (null → error) |
| `engine.orientation` | `orientation` | (`engine` null → error) |
| `engine.userType` | `userType` | null → error |
| `engine.cacheable` | `cacheable` | |
| `icon.{path,size,sha256}` | `icon` | null → error |
| `packs[].{kind,id,size}` | `packs[]` | `version` dropped; size null → error |
| `state`, `problems`, `order`, `defaultTitle`, `isDefaultTitle`, `appKey`, `visible` | — | not written |

### Files

| Path | Content |
| --- | --- |
| `static/v2/languages/<code>.json` | `{ schemaVersion: 2, revision, langCode: code, apps: V2App[] }` |
| `static/v2/index.json` | `{ schemaVersion: 2, revision, publishedAt, languages: V2IndexLanguage[] }` sorted by `englishName`, `code` |
