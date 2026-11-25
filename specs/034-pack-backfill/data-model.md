# Data model: Backfill packs (spec 034)

No schema change. The backfill writes the four nullable columns spec 028 added (migration 0023):

| Column | Set from |
|---|---|
| `pack_bytes` | the extracted (or stored) manifest's `totalBytes` |
| `pack_file_count` | its number of files |
| `icon_bytes` | the public icon's byte length (items with `icon_storage_key` only) |
| `icon_sha256` | its SHA-256, 64 lowercase hex |

Only values that are null are written; nothing else on the row changes.

## Item states and steps

| Manifest | Public icon (items with a stored icon) | Row values | Steps |
|---|---|---|---|
| missing | missing | any | extract, icon, row |
| missing | present | any | extract, row (icon values from the public icon if null) |
| present | missing | any | icon, row |
| present | present | some null | row (pack values from the stored manifest, icon values from the public icon) |
| present | present (or not wanted) | all set | none → skipped |

`extract` becomes `clean` + `extract` when the first extraction is refused because files are already there.

Before any write: `extract` needs the stored ZIP and `icon` needs the stored icon in the uploads store, else the item
is `missing` and nothing is written for it.

## Report

```ts
type BackfillOutcome = 'done' | 'skipped' | 'failed' | 'missing';
type BackfillStep = 'clean' | 'extract' | 'icon' | 'row';
interface BackfillItemReport {
  id: string;
  label: string;        // "engine ftm v1", "core crwp/the-cat v1", "lang ftm/es v1", "lang crwp/the-cat/en v1"
  outcome: BackfillOutcome;
  steps: BackfillStep[]; // done (or planned in a dry run)
  reason?: string;       // failed / missing
  noIcon: boolean;       // a language item without a stored icon
}
interface BackfillReport { dryRun: boolean; items: BackfillItemReport[] }
```
