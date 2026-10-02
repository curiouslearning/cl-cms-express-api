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

/**
 * Console bridge for the CMS preview console (POC `lib/htmlPatch.ts` admin-preview branch). It forwards
 * `console.*`, `error` and `unhandledrejection` to the parent page as
 * `{ type: 'cr-preview-log', level: 'log' | 'info' | 'warn' | 'error', msg }` (msg ≤ 500 characters), plus the POC's
 * `[CR-load]` boot milestones that the SPA watchdog looks for. The sandboxed document has an opaque origin, so the
 * target origin must be '*'; the SPA checks `event.source` instead.
 */
export const PREVIEW_CONSOLE_BRIDGE = [
  '<script>(function(){try{',
  "function s(v){try{if(v===undefined)return'undefined';if(v===null)return'null';if(typeof v==='string')return v;",
  "if(v instanceof Error)return v.message+(v.stack?' | '+String(v.stack).split('\\n').slice(0,3).join(' | '):'');",
  "if(typeof v==='object'){try{return JSON.stringify(v).slice(0,300);}catch(e){return'[object]';}}return String(v);}catch(e){return'[err]';}}",
  "function emit(level,args){try{var p=[];for(var i=0;i<args.length;i++)p.push(s(args[i]));",
  "window.parent.postMessage({type:'cr-preview-log',level:level,msg:p.join(' ').slice(0,500)},'*');}catch(e){}}",
  "['log','info','warn','error'].forEach(function(level){var orig=console[level];",
  'console[level]=function(){emit(level,arguments);try{orig.apply(console,arguments);}catch(e){}};});',
  "window.addEventListener('error',function(ev){emit('error',['[window.error]',(ev&&ev.message)||'unknown',ev&&ev.filename,ev&&ev.lineno]);});",
  "window.addEventListener('unhandledrejection',function(ev){emit('error',['[unhandledrejection]',ev&&ev.reason&&(ev.reason.message||ev.reason)]);});",
  "emit('info',['[CR-load] script running, readyState='+document.readyState]);",
  "document.addEventListener('DOMContentLoaded',function(){emit('info',['[CR-load] DOMContentLoaded']);});",
  "window.addEventListener('load',function(){emit('info',['[CR-load] window.load']);});",
  '}catch(e){}})();</script>',
].join('');

/**
 * Puts the bridge before any game script, following the POC fallback (`lib/htmlPatch.ts`): right after
 * `<head …>`; else in a new `<head>` right after `<html …>`; else right after a leading doctype (never before it,
 * which would switch the page to quirks mode); else at the very start. Tags inside HTML comments are ignored.
 * The preview CSP already allows inline scripts (games need them), so no nonce or hash is required; adding one
 * would make browsers ignore 'unsafe-inline' and break inline game code.
 */
export function injectConsoleBridge(html: string): string {
  // Same length as `html`, with comment contents blanked, so indexes found here are valid in `html`.
  const visible = html.replace(/<!--[\s\S]*?-->/g, (comment) => ' '.repeat(comment.length));
  const insertAt = (at: number, text: string): string => html.slice(0, at) + text + html.slice(at);
  const head = /<head\b[^>]*>/i.exec(visible);
  if (head) return insertAt(head.index + head[0].length, PREVIEW_CONSOLE_BRIDGE);
  const root = /<html\b[^>]*>/i.exec(visible);
  if (root) return insertAt(root.index + root[0].length, `<head>${PREVIEW_CONSOLE_BRIDGE}</head>`);
  const doctype = /^\s*<!doctype\b[^>]*>/i.exec(visible);
  if (doctype) return insertAt(doctype[0].length, PREVIEW_CONSOLE_BRIDGE);
  return PREVIEW_CONSOLE_BRIDGE + html;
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
