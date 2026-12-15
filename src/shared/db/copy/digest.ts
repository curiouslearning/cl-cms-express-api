import { createHash } from 'node:crypto';
import type { Row } from './tables';

/**
 * Row digests of the content copy (Git Issue #105, finding (d)): a checksum over a table's rows that does not depend on
 * the order the database returns them in, nor on the order of keys inside a row or a json value. The export records
 * each table's digest in the bundle; the verify recomputes it from the target's rows.
 */

const byKey = ([a]: [string, unknown], [b]: [string, unknown]): number => (a < b ? -1 : a > b ? 1 : 0);

/** JSON with every object's keys sorted, at every level (undefined values left out, as JSON.stringify does). */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(byKey);
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(',')}}`;
  }
  // A top-level undefined (never in a row read from JSON) is written as JSON.stringify writes it inside an array.
  return value === undefined ? 'null' : JSON.stringify(value);
}

/** SHA-256 (hex) of the rows' canonical JSON lines, sorted, joined with `\n`. */
export function tableDigest(rows: readonly Row[]): string {
  const lines = rows.map((row) => canonicalJson(row)).sort();
  return createHash('sha256').update(lines.join('\n')).digest('hex');
}
