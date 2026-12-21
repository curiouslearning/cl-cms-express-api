# Contract: schema proposals (API)

## Upload answer (`POST /api/content-items`)

`UploadResult.schema`: `SchemaNotice | null` (null for `core` and `lang` uploads and for replays).

```ts
type SchemaNotice =
  | { outcome: 'none' }                                     // no content-schema.json at the root or one folder down
  | { outcome: 'proposed'; appId: string }                  // stored as the linked app's proposal
  | { outcome: 'unchanged'; appId: string; revision: number } // equals the app's latest version; nothing stored
  | { outcome: 'unlinked' }                                 // the engine has no linked app; nothing stored
  | { outcome: 'invalid' | 'error'; message: string };      // refused, or the store failed; nothing stored
```

## `GET /api/apps/{id}/schema/proposal` (signed in, any role)

200 `SchemaProposal` = `ImportResult` (`definition`, `ok`, `errors`, `warnings`, `compiled`, `publicSchema`,
`versionSuggestion`, `source: 'import-upload'`, `sourceUrl: null`) plus `appId`, `contentItemId`, `engineSlug`,
`uploadedBy`, `createdAt`. 400 malformed id; 404 unknown app or no proposal.

## `DELETE /api/apps/{id}/schema/proposal` (admin)

204. 400 malformed id; 403 not an admin; 404 unknown app or no proposal.
