import { createHash } from 'node:crypto';
import type { AssetType } from '@/shared/data/asset-registry';

/** Longest slug, in code points. */
export const MAX_SLUG_LENGTH = 60;

/**
 * The slug of an asset's text (spec 019, data-model "Key rule"): trimmed, lower-cased, each whitespace run becomes
 * `-`, Unicode letters, marks and digits stay (other punctuation is dropped). Text with nothing left gets `h` plus
 * the first 8 hex characters of the SHA-256 of the text. Cut at 60 code points, then a `-` the cut leaves at the end
 * is dropped, so a slug never ends in `-` (Git Issue #73).
 */
export function slugOf(text: string): string {
  const slug = text
    .trim()
    .toLowerCase()
    .replace(/\s+/gu, '-')
    .replace(/[^\p{L}\p{M}\p{N}_-]/gu, '')
    .replace(/-{2,}/gu, '-')
    .replace(/^-|-$/gu, '');
  if (slug === '') return `h${createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 8)}`;
  return Array.from(slug).slice(0, MAX_SLUG_LENGTH).join('').replace(/-$/u, '');
}

/** `<language>.<type>.<slug>`, the first candidate key. */
export const baseKeyOf = (languageCode: string, type: AssetType, text: string): string =>
  `${languageCode}.${type}.${slugOf(text)}`;

/** The candidate for attempt `n` (1-based): the base, then `-2`, `-3`, ... */
export const candidateKey = (baseKey: string, attempt: number): string => (attempt <= 1 ? baseKey : `${baseKey}-${String(attempt)}`);
