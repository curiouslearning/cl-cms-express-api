# Data model: requirements_list_missing (no storage)

- **Gap rule**: `{ key, label, assetType, origin, needed, matching, passing, short, status, failing[{ key, text,
  failed[{ type, severity, measured }] }], failingTotal, failingTruncated }`, from one check rule whose status is not
  `complete`.
- **Type summary** (`byType[]`): `{ assetType, short, missingAudio, failingItems }`, one per asset type with a gap
  rule, in the order of `GAME_ASSET_TYPES`; `missingAudio` and `failingItems` count distinct item keys.
- **App entry** (`app`): `{ appKey, appId, state, visible, problems[] }` or null.
