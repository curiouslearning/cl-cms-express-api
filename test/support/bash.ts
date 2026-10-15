import { spawnSync } from 'node:child_process';
import path from 'node:path';

/** The repository root (scripts run from here, as they do in CI). */
export const repoRoot = path.resolve(__dirname, '../..');

export interface BashResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

/** A path bash understands on every OS (Git Bash on Windows accepts `C:/...`, not backslashes). */
export function bashPath(file: string): string {
  return file.split(path.sep).join('/');
}

/**
 * Runs a script under `bash`, from the repository root unless `cwd` says otherwise. `env` is the whole environment
 * (nothing is inherited except `PATH`, `SYSTEMROOT` and `TEMP`/`TMP`), so a missing context variable is really missing.
 */
export function runBash(
  script: string,
  args: readonly string[],
  env: Record<string, string> = {},
  cwd: string = repoRoot,
): BashResult {
  const inherited: Record<string, string> = {};
  for (const name of ['PATH', 'SYSTEMROOT', 'TEMP', 'TMP', 'TMPDIR', 'HOME']) {
    const value = process.env[name];
    if (value !== undefined) inherited[name] = value;
  }
  const result = spawnSync('bash', [script, ...args], {
    cwd,
    env: { ...inherited, ...env },
    encoding: 'utf8',
    timeout: 60_000,
  });
  if (result.error) throw result.error;
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}
