import type { V2IndexLanguage } from './v2-format.types';

/**
 * English alphabetical rules at base strength: letters that differ only by case or accents are equal ("a" = "A" =
 * "á"), and so are width variants, ligatures and invisible characters ("ß" = "ss"). The locale is fixed, so the server's
 * language settings play no part; the order depends only on the runtime's ICU data, which the image's Node version pins
 * (spec 033 research R1). Not `textCollator` of `@/shared/data/collation`: that one keeps case and accents distinct.
 */
const BY_NAME = new Intl.Collator('en', { sensitivity: 'base' });

/** Plain code-unit order: language codes and the language file's asset keys (CLT-130) are sorted with it. */
export const compareCodeUnits = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The one order rule of the index's `languages[]` (spec 033, CLT-264): by `englishName` ignoring case and accents,
 * then by `code` (plain code units; codes are lowercase slugs). The validator checks it and the generator sorts with
 * it, so they cannot disagree. Returns 0 only for the same name and the same code.
 */
export const compareIndexLanguages = (
  a: Pick<V2IndexLanguage, 'englishName' | 'code'>,
  b: Pick<V2IndexLanguage, 'englishName' | 'code'>,
): number => BY_NAME.compare(a.englishName, b.englishName) || compareCodeUnits(a.code, b.code);
