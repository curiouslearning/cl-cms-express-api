import type { LanguageApp } from '@/features/language-apps';
import type { AssetCheck } from '@/features/requirements';
import type { FileBytes } from '@/shared/data/file-bytes';
import type { AppAssetCheck, AppAssetUse, DetailedAppCheck, LanguageAsset, LanguageAssetSet, RuleAssetCheck, SizeEstimate } from './language-assets.types';

/** An asset as the rules and the content references name it, before its size is known. */
export type AssetRef = Omit<LanguageAsset, 'size'>;

/** A visible app with the keys its engine's live gameplay documents point at (Git Issue #58). */
export type UsedByApp = CheckedApp & { documentKeys: readonly string[] };

/** What the estimate leaves out (PIN P7): audio the library has no type for yet stays in the language packs. */
export const ESTIMATE_NOTE =
  "Library assets only. Audio the library has no type for yet (such as Feed The Monster's feedback audio) stays in the language packs and is not counted.";

/** A visible app with its check, or the reason its check could not run. */
export type CheckedApp = { app: LanguageApp; check: AssetCheck } | { app: LanguageApp; error: string };

/** Plain code-unit order (locale-independent), as the v2 generator sorts. */
const byCodeUnits = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const byKey = (a: AssetRef, b: AssetRef): number => byCodeUnits(a.key, b.key);

/** An asset's size: its files' bytes, or null when one has no known size or the library no longer lists it. */
const sizeOf = (files: FileBytes | undefined): number | null => (files === undefined || files.unknown > 0 ? null : files.bytes);

/** The sum of the known sizes, and how many are unknown (CLT-130 AC5). */
export function estimateOf(assets: readonly LanguageAsset[]): SizeEstimate {
  let bytes = 0;
  let unknownSizes = 0;
  for (const { size } of assets) {
    if (size === null) unknownSizes += 1;
    else bytes += size;
  }
  return { bytes, unknownSizes, note: ESTIMATE_NOTE };
}

const ruleOf = ({ key, label, assetType, needed, matching, passing, short, status, note, failures }: AssetCheck['rules'][number]): RuleAssetCheck => ({
  key,
  label,
  assetType,
  needed,
  matching,
  passing,
  short,
  status,
  note,
  failing: failures.map(({ key: itemKey, text, failed }) => ({ key: itemKey, text, failed })),
});

/** Required versus available for one visible app (CLT-130 AC3): CLT-129's check, items by key. */
export function crossCheck(entry: CheckedApp): AppAssetCheck {
  const { app } = entry;
  const base = { appId: app.appId, engine: app.engineSlug, book: app.bookSlug, title: app.title };
  if ('error' in entry) return { ...base, status: 'check-failed', message: entry.error, rules: [] };
  return { ...base, status: entry.check.status, message: null, rules: entry.check.rules.map(ruleOf) };
}

/** The same check, each rule with what it counts and checks, for the features that ask for several apps at once. */
export const detailedCheck = (entry: CheckedApp): DetailedAppCheck => ({
  ...crossCheck(entry),
  rules: 'error' in entry ? [] : entry.check.rules.map((checked) => ({ ...ruleOf(checked), allMustPass: checked.allMustPass, filter: checked.rule.filter, validations: checked.rule.validations })),
});

/** What one app uses; none for an app whose check could not run: what its rules match is then not known. */
const useOf = (entry: UsedByApp): AppAssetUse[] => {
  if ('error' in entry) return [];
  const matched = entry.check.rules.flatMap((rule) => rule.matched.map(({ key }) => key));
  return [{ appId: entry.app.appId, keys: [...new Set([...matched, ...entry.documentKeys])].sort(byCodeUnits) }];
};

/**
 * One language's asset set (CLT-130 AC1): every item a visible app's rules matched, plus every item a live content
 * document of the language points at (PIN P2), each key once, sorted by key, with its size (AC5); the estimate; and
 * each visible app's check. A matched item stays in the set when it fails a check: the app's check names it. Pure.
 */
export function resolveLanguageAssets(
  langCode: string,
  checked: readonly UsedByApp[],
  referenced: readonly AssetRef[],
  files: ReadonlyMap<string, FileBytes>,
): LanguageAssetSet {
  const refs = new Map<string, AssetRef>();
  for (const entry of checked) {
    if ('error' in entry) continue;
    for (const rule of entry.check.rules) for (const { key } of rule.matched) refs.set(key, { key, type: rule.assetType });
  }
  for (const { key, type } of referenced) refs.set(key, { key, type });
  const assets = [...refs.values()].sort(byKey).map(({ key, type }): LanguageAsset => ({ key, type, size: sizeOf(files.get(key)) }));
  return { langCode, assets, estimate: estimateOf(assets), apps: checked.map(crossCheck), uses: checked.flatMap(useOf) };
}
