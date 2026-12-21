import { hasNul } from './nul';

/**
 * Reads one cookie from a `Cookie` request header; undefined when absent or malformed: undecodable, or holding U+0000
 * once decoded (`%00`), which no value the API sets holds and Postgres text cannot (Git Issue #149).
 */
export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator === -1) continue;
    if (part.slice(0, separator).trim() !== name) continue;
    const raw = part.slice(separator + 1).trim();
    try {
      const value = decodeURIComponent(raw);
      return hasNul(value) ? undefined : value;
    } catch {
      return undefined;
    }
  }
  return undefined;
}
