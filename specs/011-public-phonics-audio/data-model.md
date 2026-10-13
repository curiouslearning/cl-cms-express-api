# Data Model: Public phonics audio

No table, column or migration changes. The stored rows of spec 009 already hold what is served:

| Row | Columns used |
|---|---|
| `grapheme_sounds` | `id`, `grapheme_id`, `audio_key`, `audio_type` |
| `words` | `id`, `audio_key`, `audio_type` |

Derived response fields (never stored):

| Type | Field | Value |
|---|---|---|
| `Sound` (also `SegmentSound`) | `publicAudioUrl` | `<base>/api/public/graphemes/{graphemeId}/sounds/{id}/audio` when `audio_key` is set, else `null` |
| `Word` | `publicAudioUrl` | `<base>/api/public/words/{id}/audio` when `audio_key` is set, else `null` |

`<base>` = `PUBLIC_API_BASE` (absolute http(s), no trailing `/`) or the request's `protocol://host`.
