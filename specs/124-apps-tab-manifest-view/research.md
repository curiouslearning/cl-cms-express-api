# Research: The Apps tab and the language app tools are views of the manifest (API)

## R1. Which image a rollback returns to

- **Finding**: cl-cms-infra-tofu's `main` pins API `b6cab01` for test (pin #43): `develop` into `main`, the work of 15
  to 18 December, which carries #121's second pull request (lists from the manifests, the dual write).
- **Consequence**: the previous image of the next release builds every list from the language manifests, so the dual
  write's purpose (#121 research R8: the image before #121 publishing the same games) is over.
- **But**: `b6cab01`'s builder still loads `language_app_overrides` for every list (`loadLanguageAppsInputs`), so the
  table cannot be dropped in the same release (constitution V). Decision: stop writing now; drop later.

## R2. What still reads the rows

- `game-manifests.adopt.ts` (`ensureLanguageManifests` and its one-time refresh) builds a missing (or never edited)
  language manifest from the automatic list, rows included. Kept: it is the change-over's own rule.
- `assemblePublishedApps` used the rows for the games not in the manifest. Changed (FR-006).
- The overrides service used them to know an app and to keep a removed app's title. Changed (FR-002 to FR-004).

## R3. Alternatives considered

- **Read-only routes and tools** (retire four writes and four tools): rejected (spec Q1): R-30 and R-38 promise them,
  tokens have no other manifest write, and it would be a product change.
- **Keep the dual write until the table is dropped**: rejected: it writes rows no running image needs and keeps a
  second list alive, against the issue's goal; and the drop then needs the same contract step anyway.
