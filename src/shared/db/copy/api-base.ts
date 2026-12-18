import type { Row } from './tables';

/**
 * The API base in resolved gameplay documents (Git Issue #105, finding (a) and the review of #106). A version's
 * `resolved` document is its authoring document (`data`) with each reference replaced by the referenced item's
 * projection, whose `…Url` values the API made absolute with its base (`PUBLIC_API_BASE`, or the request's origin):
 * `<base>/api/…`. Copied as they are, those URLs would point at the source's API.
 *
 * The URLs the API made are found by comparing `resolved` with `data`, not through `app_content_references`, which
 * keeps rows only for the newest version of each content and schema: a `…Url` string in `resolved` is the API's when
 * `data` does not hold the same string at the same place. Authored `…Url` values (links of the document's own) are
 * left alone. The export checks every API-made URL starts with `<source base>/api/`; the load replaces the source's
 * base with the target's in those URLs only; everything else stays byte for byte. Reference fingerprints are computed
 * with an empty base, so they never change.
 */

export interface ResolvedUrl {
  versionId: string;
  /** The URL's JSON Pointer in the resolved document. */
  path: string;
  url: string;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const escape = (key: string): string => key.replaceAll('~', '~0').replaceAll('/', '~1');

/** The same place in the authoring document, when it holds a container of the same kind. */
const childOf = (node: unknown, key: string | number): unknown => {
  if (typeof key === 'number') return Array.isArray(node) ? node[key] : undefined;
  return isObject(node) ? node[key] : undefined;
};

/**
 * Visits every `…Url` string of `resolved` that `data` does not hold at the same place (as `withBase` writes them: a
 * key ending in `Url` with a string value; any other value is searched). `change` may return a new string for it.
 */
function visitApiUrls(resolved: unknown, data: unknown, pointer: string, change: (path: string, url: string) => string | undefined): void {
  if (Array.isArray(resolved)) {
    resolved.forEach((item, index) => {
      visitApiUrls(item, childOf(data, index), `${pointer}/${String(index)}`, change);
    });
    return;
  }
  if (!isObject(resolved)) return;
  for (const [key, value] of Object.entries(resolved)) {
    const path = `${pointer}/${escape(key)}`;
    if (key.endsWith('Url') && typeof value === 'string') {
      if (childOf(data, key) === value) continue;
      const next = change(path, value);
      if (next !== undefined) resolved[key] = next;
    } else {
      visitApiUrls(value, childOf(data, key), path, change);
    }
  }
}

const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

/** Every non-empty `…Url` string the API made in the versions' resolved documents. */
export function resolvedUrls(versions: readonly Row[]): ResolvedUrl[] {
  const found: ResolvedUrl[] = [];
  for (const row of versions) {
    const versionId = text(row['id']);
    const resolved = row['resolved'];
    if (versionId === undefined || !isObject(resolved)) continue;
    visitApiUrls(resolved, row['data'], '', (path, url) => {
      if (url !== '') found.push({ versionId, path, url });
      return undefined;
    });
  }
  return found;
}

/**
 * An API base or URL as compared (Git Issue #105, review of #108): scheme, host and port as `new URL()` serialises
 * them (scheme and host lowercased, the scheme's default port dropped), then the path with trailing slashes removed
 * (the path stays case-sensitive), then the query and fragment. Undefined when it does not parse.
 */
function comparable(url: string): string | undefined {
  if (!URL.canParse(url)) return undefined;
  const parsed = new URL(url);
  return `${parsed.protocol}//${parsed.host}${parsed.pathname.replace(/\/+$/, '')}${parsed.search}${parsed.hash}`;
}

/** Whether two API bases name the same API: equal as compared, or byte for byte. */
export const sameApiBase = (a: string, b: string): boolean => a === b || (comparable(a) ?? a) === (comparable(b) ?? b);

/** As `sameApiBase`, but `http` and `https` count as one (second review of #108: the source's host under the other scheme). */
export function sameApiBaseAnyScheme(a: string, b: string): boolean {
  const withoutScheme = (url: string): string => (comparable(url) ?? url).replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
  return sameApiBase(a, b) || withoutScheme(a) === withoutScheme(b);
}

/** Whether a URL carries a user name or password (`https://user:pw@host`); false when it does not parse. */
export function hasUserInfo(url: string): boolean {
  if (!URL.canParse(url)) return false;
  const parsed = new URL(url);
  return parsed.username !== '' || parsed.password !== '';
}

/**
 * A URL is under a base when, compared as `comparable` writes both, it is the base or the base followed by `/`, `?` or
 * `#` (not another host); a URL that does not parse is not (review of #108).
 */
function isUnder(url: string, base: string): boolean {
  const link = comparable(url);
  const prefix = comparable(base);
  if (link === undefined || prefix === undefined || !link.startsWith(prefix)) return false;
  return link.length === prefix.length || '/?#'.includes(link.charAt(prefix.length));
}

/** Every `…Url` string of an authoring document under `base`, with its JSON Pointer. */
function visitTypedLinks(node: unknown, pointer: string, base: string, found: (path: string, url: string) => void): void {
  if (Array.isArray(node)) {
    node.forEach((item, index) => {
      visitTypedLinks(item, `${pointer}/${String(index)}`, base, found);
    });
    return;
  }
  if (!isObject(node)) return;
  for (const [key, value] of Object.entries(node)) {
    const path = `${pointer}/${escape(key)}`;
    if (key.endsWith('Url') && typeof value === 'string') {
      if (isUnder(value, base)) found(path, value);
    } else {
      visitTypedLinks(value, path, base, found);
    }
  }
}

/**
 * The links an editor typed under the source's API base (Git Issue #105, review nits): `…Url` strings in the versions'
 * authoring documents (`data`) that are `base` or start with it. Resolving copies them unchanged into `resolved`, and
 * the copy never rewrites them, so after a copy they still point at the source; the export lists them as warnings.
 */
export function typedLinksUnderBase(versions: readonly Row[], base: string): ResolvedUrl[] {
  const found: ResolvedUrl[] = [];
  for (const row of versions) {
    const versionId = text(row['id']);
    if (versionId === undefined) continue;
    visitTypedLinks(row['data'], '', base, (path, url) => {
      found.push({ versionId, path, url });
    });
  }
  return found;
}

/** The URLs that do not start with `<base>/api/`, as `<version> <path>: <url>`. */
export const urlsOutsideBase = (urls: readonly ResolvedUrl[], base: string): string[] =>
  urls.filter(({ url }) => !url.startsWith(`${base}/api/`)).map(({ versionId, path, url }) => `${versionId} ${path}: ${url}`);

/**
 * The versions with `from` replaced by `to` at the start of every API-made `…Url` that starts with `<from>/api/`. A row
 * that does not change is returned as it is (the same object), so equal bases leave every row byte for byte.
 */
export function rebaseResolved(versions: readonly Row[], from: string, to: string): { rows: Row[]; rebased: number } {
  if (from === to) return { rows: [...versions], rebased: 0 };
  let rebased = 0;
  const rows = versions.map((row) => {
    const resolved = row['resolved'];
    if (!isObject(resolved)) return row;
    const copy = structuredClone(resolved);
    const state = { changed: false };
    visitApiUrls(copy, row['data'], '', (_path, url) => {
      if (!url.startsWith(`${from}/api/`)) return undefined;
      state.changed = true;
      return `${to}${url.slice(from.length)}`;
    });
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
