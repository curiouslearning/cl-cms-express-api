import type { CheckItem, ItemFailure, Rule, RuleResult, Status, Validation } from './requirements.types';

/** Splits text into characters as a reader sees them (grapheme clusters). It holds no state of its own. */
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** Characters as a reader sees them: Hindi "पुस्तकालय" is 5, though it is 9 code points. */
export const visibleLength = (text: string): number => [...graphemes.segment(text)].length;

/** Whether an item passes one check, and what the check measured (null for audio). */
function run(validation: Validation, item: CheckItem): { passed: boolean; measured: number | null } {
  switch (validation.type) {
    case 'audioRequired':
      // The library's own audio state (PIN A4): a letter has audio when every one of its sounds is recorded, a sound
      // when a letter's use of it is, and other items when their own recording is (phonics.library-source.ts).
      return { passed: item.audioState === 'linked', measured: null };
    case 'maxTextLength': {
      const length = visibleLength(item.text);
      return { passed: length <= validation.max, measured: length };
    }
    case 'maxStones': {
      // A word not split into stones yet (0) fails: how many stones it will have is not known.
      const stones = item.segments ?? 0;
      return { passed: stones > 0 && stones <= validation.max, measured: stones };
    }
  }
}

function statusOf(short: number, failures: readonly ItemFailure[]): Status {
  if (short > 0) return 'blocking';
  if (failures.length > 0) return 'warnings';
  return 'complete';
}

/**
 * Checks one rule against the library items that match its type and filter (D6), as a pure function.
 * PIN A2: by default the rule is met when enough items pass every blocking validation, and items that still fail a
 * validation are listed and make the rule "warnings". With `allMustPass`, every matching item must pass, and the
 * minimum count is a floor.
 */
export function checkRule(rule: Rule, items: readonly CheckItem[]): RuleResult {
  const failures: ItemFailure[] = [];
  let passing = 0;
  for (const item of items) {
    const failed = rule.validations.flatMap((validation) => {
      const { passed, measured } = run(validation, item);
      return passed ? [] : [{ type: validation.type, severity: validation.severity, measured }];
    });
    if (!failed.some((failure) => failure.severity === 'blocking')) passing += 1;
    if (failed.length > 0) failures.push({ id: item.id, key: item.key, text: item.text, failed });
  }
  const allMustPass = rule.allMustPass === true;
  const needed = allMustPass ? Math.max(rule.minCount, items.length) : rule.minCount;
  const short = Math.max(0, needed - passing);
  return {
    key: rule.key,
    label: rule.label,
    assetType: rule.assetType,
    needed,
    allMustPass,
    matching: items.length,
    passing,
    short,
    status: statusOf(short, failures),
    failures,
  };
}

const RANK: Record<Status, number> = { complete: 0, warnings: 1, blocking: 2 };

/** The worst status among the rules; a list with no rules is complete. */
export function overallStatus(results: readonly Pick<RuleResult, 'status'>[]): Status {
  return results.reduce<Status>((worst, { status }) => (RANK[status] > RANK[worst] ? status : worst), 'complete');
}
