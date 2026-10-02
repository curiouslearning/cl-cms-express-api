import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';

const root = path.resolve(__dirname, '../../..');

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === 'node_modules' ? [] : sourceFiles(full);
    return full.endsWith('.ts') ? [full] : [];
  });

/** Static `from '…'`, side-effect `import '…'` and dynamic `import('…')`, with either quote style. */
const SPECIFIERS = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])([^'"]+)\1/g;

/** `src/features/<name>/<rest>` → [name, rest]; anything else → undefined. */
const featureParts = (repoPath: string): [string, string] | undefined => {
  const match = /^src\/features\/([^/]+)(?:\/(.*))?$/.exec(repoPath);
  return match?.[1] ? [match[1], match[2] ?? ''] : undefined;
};

const SCHEMA_AGGREGATOR = 'src/shared/db/schema.ts';

/**
 * Imports in `source` (a file at `file`, repo-relative) that reach into another feature's internals. Another
 * feature's public `index.ts` (`@/features/x`, `../x`, `../x/index`) is fine; anything deeper is a violation.
 * A feature's files, its `__tests__` included, may use that feature's own internals, never another's.
 */
export function crossFeatureImports(file: string, source: string): string[] {
  const own = featureParts(file)?.[0];
  const offenders: string[] = [];
  for (const match of source.matchAll(SPECIFIERS)) {
    const specifier = match[2] ?? '';
    let target: string | undefined;
    if (specifier.startsWith('@/')) target = `src/${specifier.slice(2)}`;
    else if (specifier.startsWith('.')) target = path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier));
    if (!target) continue;
    const parts = featureParts(target);
    if (!parts || parts[0] === own) continue;
    const rest = parts[1].replace(/\.ts$/, '');
    if (rest === '' || rest === 'index') continue;
    // The constitution's one sanctioned exception: the Drizzle schema aggregator re-exports each feature's
    // top-level `<x>.schema.ts`, with relative paths because drizzle-kit loads it without the path aliases
    // (Principle V). Only `*.schema` specifiers are allowed there; anything else it imports is still a violation.
    if (file === SCHEMA_AGGREGATOR && /^[^/]+\.schema$/.test(rest)) continue;
    offenders.push(`${file} imports ${specifier}`);
  }
  return offenders;
}

const steps: StepDefinitions = ({ then }) => {
  then(/^every folder under "(.*)" should have an "(.*)"$/, (dir: string, file: string) => {
    const base = path.join(root, dir);
    const missing = readdirSync(base)
      .filter((name) => name !== '__tests__' && statSync(path.join(base, name)).isDirectory())
      .filter((name) => !existsSync(path.join(base, name, file)));
    expect(missing).toEqual([]);
  });

  then("no file in the repository should import another feature's internals", () => {
    const files = [...sourceFiles(path.join(root, 'src')), ...sourceFiles(path.join(root, 'test'))];
    expect(files.length).toBeGreaterThan(50);
    const offenders = files.flatMap((file) => {
      const rel = path.relative(root, file).split(path.sep).join('/');
      return crossFeatureImports(rel, readFileSync(file, 'utf8'));
    });
    expect(offenders).toEqual([]);
  });

  then(/^the source "(.*)" in "(.*)" should be reported as (a violation|fine)$/, (source: string, file: string, verdict: string) => {
    expect(crossFeatureImports(file, source)).toHaveLength(verdict === 'a violation' ? 1 : 0);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'architecture.feature'))], [steps]);
