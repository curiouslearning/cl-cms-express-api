import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

/** The two ways to reach the database (spec 013): the URL, or the Cloud SQL connector settings. */
const URL_KEYS = ['DATABASE_URL'];
const CONNECTOR_KEYS = ['CLOUD_SQL_CONNECTION_NAME', 'DB_IAM_USER', 'DB_NAME', 'CLOUD_SQL_IP_TYPE'];

/**
 * Loads `KEY=value` lines from `filePath` into `target` when the file exists. Keys already set in
 * `target` are kept: the real environment (containers, Cloud Run) always wins over the file.
 * The real environment also chooses how to reach the database: a non-empty CLOUD_SQL_CONNECTION_NAME there drops
 * the file's DATABASE_URL, and a non-empty DATABASE_URL there drops the file's Cloud SQL settings. (PowerShell cannot
 * set a variable to "" to hide the file's value: `$env:DATABASE_URL = ""` removes it.)
 * Lines that do not parse are ignored (Node's `util.parseEnv` behaviour); values are validated
 * later by `loadEnv()`.
 */
export function loadEnvFile(filePath: string, target: NodeJS.ProcessEnv = process.env): void {
  if (!existsSync(filePath)) return;
  const chosen = (key: string): boolean => (target[key] ?? '') !== '';
  const yields = new Set([
    ...(chosen('CLOUD_SQL_CONNECTION_NAME') ? URL_KEYS : []),
    ...(chosen('DATABASE_URL') ? CONNECTOR_KEYS : []),
  ]);
  const parsed = parseEnv(readFileSync(filePath, 'utf8'));
  for (const [key, value] of Object.entries(parsed)) {
    if (target[key] === undefined && value !== undefined && !yields.has(key)) target[key] = value;
  }
}
