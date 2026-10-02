import { strFromU8, strToU8, unzipSync } from 'fflate';
import { ConflictError } from '@/shared/http/errors';
import { injectConsoleBridge, isPatchableBundle, patchWebpackPublicPath, rewriteHtmlRootPaths } from './previews.html';

export interface ExtractLimits {
  /** Total inflated bytes across the ZIP set (zip-bomb guard). */
  maxBytes: number;
  maxFiles: number;
}

export const DEFAULT_EXTRACT_LIMITS: ExtractLimits = { maxBytes: 512 * 1024 * 1024, maxFiles: 20_000 };

export interface ExtractedPackage {
  files: Map<string, Uint8Array>;
  /** The shallowest index.html, or null when there is none. */
  indexPath: string | null;
}

/** Package-relative path, or null for directories and anything that could escape the package. */
export function safeEntryPath(name: string): string | null {
  const rel = name.replace(/\\/g, '/');
  if (rel.endsWith('/') || rel.startsWith('/') || /^[a-zA-Z]:/.test(rel)) return null;
  const segments = rel.split('/');
  if (segments.some((segment) => segment === '..' || segment === '.' || segment === '')) return null;
  return rel;
}

const shallowestIndex = (paths: string[]): string | null =>
  paths
    .filter((p) => /(^|\/)index\.html$/i.test(p))
    .sort((a, b) => a.split('/').length - b.split('/').length || a.length - b.length)[0] ?? null;

/**
 * Extracts ZIPs in order (engine, book, language): later files overwrite earlier ones, as on device.
 * Applies the device's HTML/webpack path transforms. Refuses packages over the limits before inflating.
 */
export function extractPackage(zips: Uint8Array[], limits: ExtractLimits = DEFAULT_EXTRACT_LIMITS): ExtractedPackage {
  const files = new Map<string, Uint8Array>();
  let bytes = 0;
  let count = 0;
  for (const zip of zips) {
    const entries = unzipSync(zip, {
      filter: (file) => {
        if (safeEntryPath(file.name) === null) return false;
        bytes += file.originalSize;
        count += 1;
        if (bytes > limits.maxBytes || count > limits.maxFiles) {
          throw new ConflictError('This package is too large to preview');
        }
        return true;
      },
    });
    for (const [name, data] of Object.entries(entries)) {
      const rel = safeEntryPath(name);
      if (rel !== null) files.set(rel, data);
    }
  }

  const indexPath = shallowestIndex([...files.keys()]);
  if (indexPath !== null) {
    const html = files.get(indexPath);
    if (html) files.set(indexPath, strToU8(injectConsoleBridge(rewriteHtmlRootPaths(strFromU8(html)))));
  }
  for (const [file, data] of files) {
    if (!isPatchableBundle(file)) continue;
    const js = strFromU8(data);
    const patched = patchWebpackPublicPath(js);
    if (patched !== js) files.set(file, strToU8(patched));
  }
  return { files, indexPath };
}

/** A tiny least-recently-used cache of extracted packages, keyed by ZIP set. */
export function createPackageCache(capacity = 8) {
  const entries = new Map<string, ExtractedPackage>();
  return {
    get: (key: string): ExtractedPackage | undefined => {
      const hit = entries.get(key);
      if (hit) {
        entries.delete(key);
        entries.set(key, hit);
      }
      return hit;
    },
    set: (key: string, value: ExtractedPackage): void => {
      entries.delete(key);
      entries.set(key, value);
      while (entries.size > capacity) {
        const oldest = entries.keys().next().value;
        if (oldest === undefined) break;
        entries.delete(oldest);
      }
    },
  };
}
