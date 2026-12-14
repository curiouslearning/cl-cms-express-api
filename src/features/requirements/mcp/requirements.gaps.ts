import { GAME_ASSET_TYPES, type GameAssetType } from '@/shared/data/asset-registry';
import type { CheckResult, CheckedRule } from '../requirements.types';

/** The language's app entry for the game (spec 029), as the `appOf` port gives it; null when the language has none. */
export interface GameApp {
  appKey: string;
  appId: string;
  state: 'on' | 'off' | 'removed';
  visible: boolean;
  problems: { code: string }[];
}

type Failure = CheckedRule['failures'][number];

export interface GapRule extends Omit<CheckedRule, 'failures' | 'allMustPass' | 'replaces'> {
  failing: Omit<Failure, 'id'>[];
  failingTotal: number;
  failingTruncated: boolean;
}

export interface TypeGap {
  assetType: GameAssetType;
  short: number;
  missingAudio: number;
  failingItems: number;
}

export interface Gaps {
  engineSlug: string;
  coreSlug: string | null;
  languageCode: string;
  status: CheckResult['status'];
  app: GameApp | null;
  byType: TypeGap[];
  rules: GapRule[];
}

/**
 * Spec 086: what a game still needs in a language, from its requirements check. Complete rules are left out; each other
 * rule names at most `max` failing items; the per-type sums count each failing item (by key) once.
 */
export function toGaps(check: CheckResult, app: GameApp | null, max: number): Gaps {
  const open = check.rules.filter((rule) => rule.status !== 'complete');
  const rules = open.map(({ failures, allMustPass: _allMustPass, replaces: _replaces, ...rule }): GapRule => ({
    ...rule,
    failing: failures.slice(0, max).map(({ key, text, failed }) => ({ key, text, failed })),
    failingTotal: failures.length,
    failingTruncated: failures.length > max,
  }));
  const byType = GAME_ASSET_TYPES.flatMap((assetType): TypeGap[] => {
    const ofType = open.filter((rule) => rule.assetType === assetType);
    if (ofType.length === 0) return [];
    const failures = ofType.flatMap((rule) => rule.failures);
    const keys = (list: Failure[]): number => new Set(list.map((item) => item.key)).size;
    return [
      {
        assetType,
        short: ofType.reduce((sum, rule) => sum + rule.short, 0),
        missingAudio: keys(failures.filter((item) => item.failed.some((failed) => failed.type === 'audioRequired'))),
        failingItems: keys(failures),
      },
    ];
  });
  return { engineSlug: check.engineSlug, coreSlug: check.coreSlug, languageCode: check.languageCode, status: check.status, app, byType, rules };
}
