# Data model: Manifest states (#122)

## `game_manifests` (changed)

| Column | Type | Rule |
|---|---|---|
| `state` | text, not null, default `'production'` | check `state in ('development', 'qa', 'production')` |

Migration `0039_game-manifest-state` (0038 before `develop` took #63's `0038_audit-log`) (expand): adds the column with its default (every existing row becomes
`production`) and the check. Down: drops the check, then the column, guarded
`-- guard: column game_manifests.state default 'production'` (a database where a manifest is in Development or QA
needs `--allow-data-loss`: the state would be lost).

## State machine

```
            promote (editor, session, cross-check passes, a visible game)
 development ───────────────────────────────▶ qa
      ▲  ◀─────────────────────────────────── │
      │        move back (editor, session)    │ Publish (language manifest, active language,
      │                                       ▼ a visible game; written to the live files)
 created                                  production ◀── migration, change-over
```

- `production` has no way out. A change of a manifest in Production or Development keeps its state.
- A manifest in `qa` cannot be changed or deleted (409 `MANIFEST_IN_QA`).
- Publish writes the language manifests in `qa` or `production`; after the revision is recorded, each one it wrote is
  `production`.

## QA location (content bucket)

| Key | Content |
|---|---|
| `<root>/manifests/<manifest id>.json` | A v2 language file (`schemaVersion` 2) made from the manifest the way Publish makes one, `revision` = the manifest's version, no `assets`. Present exactly while the manifest is in QA. |
| `<root>/index.json` | `{ "schemaVersion": 2, "updatedAt": "<ISO>", "manifests": [{ "id", "purpose", "langCode", "name", "version", "path" }] }`, the manifests in QA in list order. |

`<root>` defaults to `static/qa`, set once (`buildCms({ qaRoot })`), refused inside `static/v2`. Written with
`application/json` and `Cache-Control: no-cache`.

## State-change event (port `onStateChange`)

```ts
{ manifestId: string; langCode: string; purpose: GameManifestPurpose; version: number;
  from: GameManifestState; to: GameManifestState; action: 'promote' | 'move-back' | 'publish'; by: string; at: Date }
```
