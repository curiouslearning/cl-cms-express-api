import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

/**
 * Loads `KEY=value` lines from `filePath` into `target` when the file exists. Keys already set in
 * `target` are kept: the real environment (containers, Cloud Run) always wins over the file.
 * Lines that do not parse are ignored (Node's `util.parseEnv` behaviour); values are validated
 * later by `loadEnv()`.
 */
export function loadEnvFile(filePath: string, target: NodeJS.ProcessEnv = process.env): void {
  if (!existsSync(filePath)) return;
  const parsed = parseEnv(readFileSync(filePath, 'utf8'));
  for (const [key, value] of Object.entries(parsed)) {
    if (target[key] === undefined && value !== undefined) target[key] = value;
  }
}
