import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '../../../..');

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === '__tests__' ? [] : sourceFiles(full);
    return full.endsWith('.ts') ? [full] : [];
  });

/** Non-test files under `dir` (repo-relative) that import any other feature (even through its index). */
export function filesImportingAFeature(dir: string): string[] {
  const own = dir.split('/').pop() ?? '';
  return sourceFiles(path.join(root, dir)).flatMap((file) => {
    const source = readFileSync(file, 'utf8');
    const imports = [...source.matchAll(/(?:from\s*|import\s*\(\s*|import\s+)(['"])([^'"]+)\1/g)].map((m) => m[2] ?? '');
    const offending = imports.some((specifier) => {
      const feature = /^@\/features\/([^/]+)/.exec(specifier)?.[1];
      if (feature !== undefined) return feature !== own;
      return specifier.startsWith('..') && /(^|\/)features(\/|$)/.test(path.posix.normalize(path.posix.join(dir, specifier)));
    });
    return offending ? [path.relative(root, file)] : [];
  });
}
