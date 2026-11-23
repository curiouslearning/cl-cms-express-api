import type { V2IndexLanguage } from './v2-format.types';

/**
 * English alphabetical rules with case and accents ignored ("a" = "A" = "á"). The locale is fixed, so the server's
 * language settings play no part and the order is the same on every machine (spec 033 research R1).
 */
const BY_NAME = new Intl.Collator('en', { sensitivity: 'base' });

/**
 * The one order rule of the index's `languages[]` (spec 033, CLT-264): by `englishName` ignoring case and accents,
 * then by `code` (plain code units; codes are lowercase slugs). The validator checks it and the generator sorts with
 * it, so they cannot disagree. Returns 0 only for the same name and the same code.
 */
export const compareIndexLanguages = (
  a: Pick<V2IndexLanguage, 'englishName' | 'code'>,
  b: Pick<V2IndexLanguage, 'englishName' | 'code'>,
): number => BY_NAME.compare(a.englishName, b.englishName) || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0);
