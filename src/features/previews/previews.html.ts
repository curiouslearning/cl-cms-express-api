/**
 * Ported from POC `lib/htmlPatch.ts`: root-relative `src`/`href`/`action` paths become document-relative,
 * so a game built for the site root runs under `/api/previews/{token}/`.
 */
export function rewriteHtmlRootPaths(html: string): string {
  return html.replace(
    /((?:src|href|action)=["'])(\/(?![/"#])([^"']*?))(["'])/gi,
    (_match, prefix: string, rootPath: string, _inner: string, quote: string) => `${prefix}.${rootPath}${quote}`,
  );
}

/** Ported from POC `previewStore.ts`: webpack's runtime publicPath "/" becomes "./" so chunks load relatively. */
export function patchWebpackPublicPath(js: string): string {
  if (!js.includes('__webpack_require__') && !js.includes('.publicPath')) return js;
  return js.replace(/(\.(p|publicPath)\s*=\s*)"\/"/g, '$1"./"').replace(/(\.(p|publicPath)\s*=\s*)'\/'/g, "$1'./'");
}

/** Root-level bundles and CRA-style `static/js/` bundles are the ones webpack builds load chunks from. */
export const isPatchableBundle = (file: string): boolean =>
  file.endsWith('.js') && (file.startsWith('static/js/') || !file.includes('/'));

const MIME_BY_EXT: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.eot': 'application/vnd.ms-fontobject',
  '.riv': 'application/octet-stream',
  '.lottie': 'application/zip',
  '.txt': 'text/plain; charset=utf-8',
};

export function mimeForPath(file: string): string {
  const dot = file.lastIndexOf('.');
  return (dot >= 0 ? MIME_BY_EXT[file.slice(dot).toLowerCase()] : undefined) ?? 'application/octet-stream';
}
