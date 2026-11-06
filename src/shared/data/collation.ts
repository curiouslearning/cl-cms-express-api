/**
 * The one text order of the library (and of every list built on it): the root collation, so an order never depends on
 * the host's ICU locale (`localeCompare` with no locale follows the machine's). Case and accents are distinct
 * (`variant`), so no two different texts compare equal.
 */
export const textCollator = new Intl.Collator('und', { sensitivity: 'variant' });

/** Compares two strings with the shared collator. */
export const compareText = (a: string, b: string): number => textCollator.compare(a, b);
