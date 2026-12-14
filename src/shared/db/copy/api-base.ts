import type { Row } from './tables';

/**
 * The API base in resolved gameplay documents (Git Issue #105, finding (a)). A version's `resolved` document is its
 * authoring document with each reference (at the JSON Pointers its `app_content_references` rows name) replaced by the
 * referenced item, whose `…Url` values the API made absolute with its base (`PUBLIC_API_BASE`, or the request's
 * origin). Copied as they are, those URLs would point at the source's API. The export checks they all start with the
 * source's base; the load replaces that base with the target's, in those places only; everything else stays byte for
 * byte. Reference fingerprints are computed with an empty base, so they never change.
 */

export interface ResolvedUrl {
  versionId: string;
  /** The reference's JSON Pointer in the document. */
  path: string;
  url: string;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const unescape = (segment: string): string => segment.replaceAll('~1', '/').replaceAll('~0', '~');

/** The parent of the value at `pointer` and its key; undefined for the root or a path that leads nowhere. */
function locate(document: unknown, pointer: string): { parent: Record<string, unknown> | unknown[]; key: string } | undefined {
  const segments = pointer.split('/').slice(1).map(unescape);
  const key = segments.pop();
  if (key === undefined) return undefined;
  let parent: unknown = document;
  for (const segment of segments) parent = Array.isArray(parent) ? parent[Number(segment)] : isObject(parent) ? parent[segment] : undefined;
  return Array.isArray(parent) || isObject(parent) ? { parent, key } : undefined;
}

const valueAt = ({ parent, key }: { parent: Record<string, unknown> | unknown[]; key: string }): unknown =>
  Array.isArray(parent) ? parent[Number(key)] : parent[key];

/**
 * Visits every `…Url` string in a projection, as the API's `withBase` does: a key ending in `Url` with a string value;
 * any other value is searched. `change` may return a new string for it.
 */
function visitUrls(node: unknown, change: (url: string) => string | undefined): void {
  if (Array.isArray(node)) {
    for (const item of node) visitUrls(item, change);
    return;
  }
  if (!isObject(node)) return;
  for (const [key, value] of Object.entries(node)) {
    if (key.endsWith('Url') && typeof value === 'string') {
      const next = change(value);
      if (next !== undefined) node[key] = next;
    } else {
      visitUrls(value, change);
    }
  }
}

const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

/** Reference paths per content version id. */
function pathsByVersion(references: readonly Row[]): Map<string, string[]> {
  const paths = new Map<string, string[]>();
  for (const row of references) {
    const version = text(row['content_version_id']);
    const path = text(row['path']);
    if (version === undefined || path === undefined) continue;
    paths.set(version, [...(paths.get(version) ?? []), path]);
  }
  return paths;
}

/** Every non-empty `…Url` string inside the references of the versions' resolved documents. */
export function resolvedUrls(versions: readonly Row[], references: readonly Row[]): ResolvedUrl[] {
  const paths = pathsByVersion(references);
  const found: ResolvedUrl[] = [];
  for (const row of versions) {
    const versionId = text(row['id']);
    const resolved = row['resolved'];
    if (versionId === undefined || !isObject(resolved)) continue;
    for (const path of paths.get(versionId) ?? []) {
      const where = locate(resolved, path);
      if (where === undefined) continue;
      visitUrls(valueAt(where), (url) => {
        if (url !== '') found.push({ versionId, path, url });
        return undefined;
      });
    }
  }
  return found;
}

/** The URLs that do not start with `<base>/`, as `<version> <path>: <url>`. */
export const urlsOutsideBase = (urls: readonly ResolvedUrl[], base: string): string[] =>
  urls.filter(({ url }) => !url.startsWith(`${base}/`)).map(({ versionId, path, url }) => `${versionId} ${path}: ${url}`);

/**
 * The versions with `from` replaced by `to` at the start of every `…Url` inside their references. A row that does not
 * change is returned as it is (the same object), so equal bases leave every row byte for byte.
 */
export function rebaseResolved(versions: readonly Row[], references: readonly Row[], from: string, to: string): { rows: Row[]; rebased: number } {
  if (from === to) return { rows: [...versions], rebased: 0 };
  const paths = pathsByVersion(references);
  let rebased = 0;
  const rows = versions.map((row) => {
    const versionId = text(row['id']);
    const resolved = row['resolved'];
    const versionPaths = versionId === undefined ? [] : (paths.get(versionId) ?? []);
    if (!isObject(resolved) || versionPaths.length === 0) return row;
    const copy = structuredClone(resolved);
    const state = { changed: false };
    for (const path of versionPaths) {
      const where = locate(copy, path);
      if (where === undefined) continue;
      visitUrls(valueAt(where), (url) => {
        if (!url.startsWith(`${from}/`)) return undefined;
        state.changed = true;
        return `${to}${url.slice(from.length)}`;
      });
    }
    if (!state.changed) return row;
    rebased += 1;
    return { ...row, resolved: copy };
  });
  return { rows, rebased };
}

/** The report line: the base change and how many documents it touched. */
export function apiBaseLine(from: string | null, to: string | undefined, rebased: number, hasUrls: boolean): string {
  if (!hasUrls) return 'api base: not needed (no resolved URL)';
  if (from === to) return `api base: ${to}, unchanged`;
  return `api base: ${String(from)} -> ${String(to)}, ${String(rebased)} resolved document(s) rebased`;
}
