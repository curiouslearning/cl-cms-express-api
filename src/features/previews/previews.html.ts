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
 * An in-memory `localStorage` and `sessionStorage` for a draft preview's page (Git Issue #57), only where the browser
 * refuses the real one: reading it throws in the sandbox's opaque origin, and Feed The Monster stops there. The sandbox
 * stays as it is, and what the game stores is gone with the page.
 */
export const STORAGE_STAND_IN = [
  '<script>(function(){function memory(){var kept=new Map();return{',
  'getItem:function(k){k=String(k);return kept.has(k)?kept.get(k):null;},',
  'setItem:function(k,v){kept.set(String(k),String(v));},',
  'removeItem:function(k){kept.delete(String(k));},',
  'clear:function(){kept.clear();},',
  'key:function(i){var k=Array.from(kept.keys())[i];return k===undefined?null:k;},',
  'get length(){return kept.size;}};}',
  "['localStorage','sessionStorage'].forEach(function(name){try{void window[name];}catch(e){",
  'Object.defineProperty(window,name,{value:memory(),configurable:true});}});',
  '})();</script>',
].join('');

/** The entry page of a draft preview: the stand-in goes right before the console bridge, so before the game's scripts. */
export const withStorageStandIn = (html: string): string => html.replace(PREVIEW_CONSOLE_BRIDGE, () => STORAGE_STAND_IN + PREVIEW_CONSOLE_BRIDGE);

/**
 * Puts the bridge before every `<script>` element of the page, following the POC fallback (`lib/htmlPatch.ts`):
 * right after `<head …>`; else in a new `<head>` right after `<html …>`; else right after a leading doctype (never
 * before it, which would switch the page to quirks mode); else at the very start (after a byte order mark). If a
 * `<script>` comes before that point, the bridge goes right before that first script instead. Tags inside comments
 * and inside `<template>` or raw-text elements are ignored, and nothing is inserted there. Code that runs without a
 * `<script>` element (for example an inline `on…` attribute on an element before the first script) may still run
 * before the bridge. The preview CSP already allows inline scripts (games need them), so no nonce or hash is
 * required; adding one would make browsers ignore 'unsafe-inline' and break inline game code.
 */
export function injectConsoleBridge(html: string): string {
  const insertAt = (at: number, text: string): string => html.slice(0, at) + text + html.slice(at);
  const { head, root, doctype, start, firstScript } = scanPageStart(html);
  const [at, text] =
    head !== undefined
      ? [head, PREVIEW_CONSOLE_BRIDGE]
      : root !== undefined
        ? [root, `<head>${PREVIEW_CONSOLE_BRIDGE}</head>`]
        : [doctype ?? start, PREVIEW_CONSOLE_BRIDGE];
  if (firstScript !== undefined && firstScript < at) return insertAt(firstScript, PREVIEW_CONSOLE_BRIDGE);
  return insertAt(at, text);
}

const BYTE_ORDER_MARK = String.fromCharCode(0xfeff);

/**
 * Elements whose contents are not part of the page: raw text (a `<head>` inside them is not a tag), and `<template>`,
 * whose markup is inert, so nothing is found or inserted inside it.
 */
const RAW_TEXT = new Set(['script', 'style', 'title', 'textarea', 'xmp', 'noscript', 'iframe', 'noembed', 'noframes', 'template']);

interface PageStart {
  /** Just after the first real `<head …>` tag. */
  head?: number;
  /** Just after the first real `<html …>` tag. */
  root?: number;
  /** Just after a doctype that opens the page. */
  doctype?: number;
  /** After a leading byte order mark, which must stay first. */
  start: number;
  /** Where the first real `<script>` tag starts, if it comes before `<head>`. */
  firstScript?: number;
}

/** The index just after the `>` that closes the tag starting at `from`, honouring quoted attribute values. */
const endOfTag = (html: string, from: number): number => {
  let afterEquals = false;
  for (let i = from; i < html.length; i += 1) {
    const ch = html.charAt(i);
    if (ch === '>') return i + 1;
    if ((ch === '"' || ch === "'") && afterEquals) {
      const close = html.indexOf(ch, i + 1);
      if (close === -1) return html.length;
      i = close;
      afterEquals = false;
    } else if (ch === '=') afterEquals = true;
    else if (!/\s/.test(ch)) afterEquals = false;
  }
  return html.length;
};

/**
 * A small HTML tag scanner: it skips comments, reads tags with quoted attribute values (so `data-x="a>b"` does
 * not end a tag), and skips the contents of raw-text elements such as `<script>` and `<style>` and of `<template>`.
 */
function scanPageStart(html: string): PageStart {
  const start = html.startsWith(BYTE_ORDER_MARK) ? 1 : 0;
  const result: PageStart = { start };
  let i = start;
  while (i < html.length) {
    const open = html.indexOf('<', i);
    if (open === -1) break;
    if (html.startsWith('<!--', open)) {
      const close = html.indexOf('-->', open + 4);
      i = close === -1 ? html.length : close + 3;
      continue;
    }
    const next = html.charAt(open + 1);
    if (next === '!' || next === '?') {
      // Like browsers, a doctype, `<!…>` or `<?…>` ends at the first `>`, even inside quotes.
      const close = html.indexOf('>', open + 2);
      i = close === -1 ? html.length : close + 1;
      const opensPage = html.slice(start, open).trim() === '';
      if (opensPage && /^<!doctype\b/i.test(html.slice(open, open + 10))) result.doctype ??= i;
      continue;
    }
    if (next === '/') {
      i = endOfTag(html, open + 2);
      continue;
    }
    const name = /^[A-Za-z][A-Za-z0-9-]*/.exec(html.slice(open + 1, open + 64))?.[0].toLowerCase();
    if (!name) {
      i = open + 1;
      continue;
    }
    if (name === 'script') result.firstScript ??= open;
    i = endOfTag(html, open + 1 + name.length);
    if (name === 'head') return { ...result, head: i };
    if (name === 'html') result.root ??= i;
    if (RAW_TEXT.has(name)) {
      // Case-insensitive search from `i` (lower-casing the page could shift indexes for some characters).
      const closing = new RegExp(`</${name}`, 'gi');
      closing.lastIndex = i;
      i = closing.exec(html)?.index ?? html.length;
    }
  }
  return result;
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
