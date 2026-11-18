// The POC's two static rewrites of an extracted pack (spec 028 FR-008, research R8), ported from
// Curious-Learning-Deploy `server/packStore.ts` (PACK_PATCH_VERSION, findIndexHtml, patchWebpackPublicPathOnDisk) and
// `lib/htmlPatch.ts` (rewriteHtmlRootPaths). Copied, never imported; golden files made with the POC's own code keep the
// output byte for byte the same (__tests__/fixtures/pack-rewrites).

/** The rewrite version written to every pack manifest (`patchVersion`): the POC's `PACK_PATCH_VERSION`. */
export const PACK_PATCH_VERSION = '2';

/** Root-relative `src`, `href` and `action` values become document-relative (`/x` → `./x`); `//`, `/"` and `/#` stay. */
export const rewriteHtmlRootPaths = (html: string): string =>
  html.replace(
    /((?:src|href|action)=["'])(\/(?![/"#])([^"']*?))(["'])/gi,
    (_match, prefix: string, path: string, _inner: string, quote: string) => `${prefix}.${path}${quote}`,
  );

/** The pack's entry page: an `index.html` (any case) with the fewest path segments, then the shortest path. */
export const findIndexHtml = (paths: readonly string[]): string | null => {
  const indexes = paths.filter((p) => /(^|\/)index\.html$/i.test(p));
  indexes.sort((a, b) => a.split('/').length - b.split('/').length || a.length - b.length);
  return indexes[0] ?? null;
};

/** A JS bundle whose webpack public path may be patched: a `.js` file at the root or under `static/js/`. */
export const isPublicPathCandidate = (path: string): boolean =>
  path.endsWith('.js') && (path.startsWith('static/js/') || !path.includes('/'));

/**
 * Sets webpack's public path `"/"` (or `'/'`) to `"./"` in a bundle that mentions `__webpack_require__` or
 * `.publicPath`; anything else comes back unchanged (the same string). The caller checks `isPublicPathCandidate`.
 */
export const patchWebpackPublicPath = (text: string): string => {
  if (!text.includes('__webpack_require__') && !text.includes('.publicPath')) return text;
  return text.replace(/(\.(p|publicPath)\s*=\s*)"\/"/g, '$1"./"').replace(/(\.(p|publicPath)\s*=\s*)'\/'/g, "$1'./'");
};

/**
 * The bytes to store for one pack file, or `undefined` when they are the ZIP's bytes unchanged. As in the POC, the
 * entry page is always decoded as UTF-8 and written back; a bundle only when the patch changed its text.
 */
export const rewritePackFile = (path: string, indexRel: string, bytes: Uint8Array): Uint8Array | undefined => {
  if (path === indexRel) return new Uint8Array(Buffer.from(rewriteHtmlRootPaths(Buffer.from(bytes).toString('utf8')), 'utf8'));
  if (!isPublicPathCandidate(path)) return undefined;
  const text = Buffer.from(bytes).toString('utf8');
  const patched = patchWebpackPublicPath(text);
  return patched === text ? undefined : new Uint8Array(Buffer.from(patched, 'utf8'));
};

/** Whether a file is read whole to be rewritten (the entry page, or a candidate bundle); others are streamed. */
export const isRewriteCandidate = (path: string, indexRel: string): boolean =>
  path === indexRel || isPublicPathCandidate(path);
