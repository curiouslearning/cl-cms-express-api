# Published files for groups (slice 2): proposal

**Proposal, not agreed.** The parent app team has not seen it. It becomes `parent-app-contract` 1.4 only once they
agree; nothing here is written to a bucket before then.

| Path | What it is |
|---|---|
| `static/v2/groups/<code>.json` | What one group gets |
| `static/v2/manifests/<manifestId>.json` | One group manifest, in the shape of a language file (contract section 4), without `assets` |

```json
{
  "schemaVersion": 2,
  "revision": 42,
  "code": "pilot-north",
  "languages": [
    { "code": "hausa", "manifestId": "…", "manifestVersion": 7, "path": "static/v2/manifests/….json" }
  ]
}
```

- Both are served like language files (60-second cache) and carry the Publish's `revision`. They are written after the
  language files and before `index.json`.
- `index.json` and the language files do not change and name no group. `schemaVersion` stays 2.
- The file holds no group name, description or status. A closed group lists no languages.

## What the app would do

1. Keep at most one group code, received from a link or typed. How it arrives is the app team's decision.
2. With no code, behave exactly as today.
3. With a code, read the group's file when it checks for a new publish. For a language it lists, read `path` in place
   of `static/v2/languages/<code>.json`; for any other language, read the usual file.
4. The group's file answers 403 or 404: use normal content, keep the code and try again at the next check. Offline or
   5xx: keep what is installed.
5. A listed language that is not in `index.json`: ignore it.
6. Put the group code, `manifestId` and `manifestVersion` in usage data (needed by #66).

## Questions for the parent app team

- Can links and QR codes carry an optional group code next to the coach's fields, including through a Play Store
  install?
- May a phone that already has the app join a group by link, or only a new install?
- Should a new code replace the old one?
- Is one extra small file per check acceptable on poor connections?
