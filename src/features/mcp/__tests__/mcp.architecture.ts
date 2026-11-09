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

/**
 * Imports of the SDK's HTTP auth, legacy SSE transport or Express middleware modules in `source`. This server speaks
 * Streamable HTTP statelessly behind its own token guard, so none of them is used (and none should creep in).
 */
export function forbiddenSdkImports(source: string): string[] {
  const specifiers = [...source.matchAll(/(?:from\s*|import\s*\(\s*|import\s+)(['"])([^'"]+)\1/g)].map((m) => m[2] ?? '');
  return specifiers.filter((specifier) => /^@modelcontextprotocol\/sdk\/server\/(auth|sse|middleware)(\/|\.js|$)/.test(specifier));
}
