import type { Origin, Rule } from './requirements.types';

export interface MergedRule {
  rule: Rule;
  origin: Origin;
  /** A book rule that took the place of the engine rule with the same key (#15). */
  replaces: boolean;
}

/**
 * A book's list on top of its engine's (D2): a book rule replaces the engine rule with the same key, in its place, and
 * the book's other rules are added after the engine's. PIN A7: a book can't remove an engine rule.
 */
export function mergeRules(engine: readonly Rule[], core: readonly Rule[]): MergedRule[] {
  const coreByKey = new Map(core.map((rule) => [rule.key, rule]));
  const engineKeys = new Set(engine.map((rule) => rule.key));
  return [
    ...engine.map((rule): MergedRule => {
      const replacement = coreByKey.get(rule.key);
      return replacement ? { rule: replacement, origin: 'core', replaces: true } : { rule, origin: 'engine', replaces: false };
    }),
    ...core.filter((rule) => !engineKeys.has(rule.key)).map((rule): MergedRule => ({ rule, origin: 'core', replaces: false })),
  ];
}
