# Contract: v2 file generator (in-process, `@/features/v2-publish`)

Consumers: T7 publish (CLT-209, via its `loadV2Snapshot`), T19 preview, tests. No HTTP surface.

## Exports from `src/features/v2-publish/index.ts`

```ts
export function generateV2Files(snapshot: V2Snapshot, validator?: V2Validator): V2Files;
export function isPublishableLanguage(entry: V2SnapshotLanguage): boolean;   // status active + >= 1 visible app
export class V2GenerateError extends Error { readonly file: string; readonly issues: readonly V2Issue[] }
export type { V2Files, V2Snapshot, V2SnapshotLanguage, V2SnapshotLanguageFields };
```

## Behaviour

| Given | Output |
| --- | --- |
| `active` language, 2 visible apps | `languages/<code>.json` with the 2 apps in list order; index entry `appCount: 2` |
| `active` language, 0 visible apps | no file, no index entry |
| `draft` / `retired` language | no file, no index entry |
| no publishable language | only `static/v2/index.json`, `languages: []` |
| visible + blocked apps | only the visible ones |
| any | index sorted by `englishName` (ignoring case and accents, spec 033), `code`; every file `schemaVersion: 2` and the same `revision`; index `publishedAt` |
| any file fails the spec 026 validator | throws `V2GenerateError` (first failing file in output order, all its issues) |
| visible app missing engine/url/userType/icon/pack size | throws `V2GenerateError` (language file, `/apps/<i>/<field>`) |
| a code that is not a slug (`SLUG_PATTERN`), checked first | throws `V2GenerateError` (`file` = `static/v2/index.json`, issue `/languages`) |
| same code twice in the snapshot | throws `V2GenerateError` (`file` = `static/v2/index.json`, issue `/languages`) |
| `language.code !== apps.langCode` | throws `V2GenerateError` (`file` = language file path, issue `/langCode`) |
| revision 0 with a publishable language | throws `V2GenerateError` (that language file, `/revision`); with none: the index |

- Never reads a clock, environment, repository or network; does not mutate the snapshot.
- Map order: language files in index order, then `static/v2/index.json`. Map order is for determinism only; T7
  decides write order.
- The map keys are the full published set: a `static/v2/languages/*.json` in the bucket that is not a key is stale;
  T7 decides what to do with it.
- `V2GenerateError` is not an HTTP error; T7 maps it to `UnprocessableEntityError('V2_INVALID_FILE', …)` (422).
- Texts: compact `JSON.stringify`, keys in the spec 026 example order.

## Example

Snapshot (abbreviated):

```json
{
  "revision": 42,
  "publishedAt": "2026-11-13T10:00:00.000Z",
  "languages": [
    { "language": { "code": "spanish", "status": "active", "displayName": "Spanish", "displayNameNative": "Español",
                    "languageInEnglishName": "Spanish", "script": "Latin", "direction": "ltr" },
      "apps": { "langCode": "spanish", "visibleCount": 2, "apps": ["…two visible apps…"] } },
    { "language": { "code": "arabic", "status": "active", "…": "…", "direction": "rtl" },
      "apps": { "langCode": "arabic", "visibleCount": 1, "apps": ["…"] } },
    { "language": { "code": "fr", "status": "draft", "…": "…" }, "apps": { "langCode": "fr", "visibleCount": 1, "apps": ["…"] } }
  ]
}
```

Output (keys of the map): `static/v2/languages/arabic.json`, `static/v2/languages/spanish.json`,
`static/v2/index.json`; their texts are the compact forms of `src/features/v2-format/examples/…` (the golden test).
