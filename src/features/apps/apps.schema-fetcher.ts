// Loading an app's content schema from the app itself (spec 010 US5, contract v2 §4, research R9).
//
// Known MVP risk (accepted, contract §4): an admin can make the API fetch any http(s) URL, internal addresses
// included (SSRF). The fetch is admin-only, GET only, sends no credentials, and is bounded in time, size and
// redirects.

/** Every problem fetching a schema; `reason` is safe to show to the admin. */
export class SchemaFetchError extends Error {
  constructor(public readonly reason: string) {
    super(reason);
    this.name = 'SchemaFetchError';
  }
}

/** Fetches the JSON object at a URL, or throws a SchemaFetchError. Injected so tests never reach the network. */
export type SchemaFetcher = (url: string) => Promise<Record<string, unknown>>;

/** The part of the platform `fetch` the fetcher uses (`globalThis.fetch` fits). */
export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export const SCHEMA_FETCH_TIMEOUT_MS = 10_000;
export const MAX_SCHEMA_BYTES = 5 * 1024 * 1024;
export const MAX_SCHEMA_REDIRECTS = 3;

export interface HttpSchemaFetcherOptions {
  fetch?: FetchLike;
  /** One deadline for the whole fetch: every redirect and the body. */
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
}

const SCHEMA_FILE = 'content-schema.json';
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const isHttp = (url: URL): boolean => url.protocol === 'http:' || url.protocol === 'https:';
const hasCredentials = (url: URL): boolean => url.username !== '' || url.password !== '';

/** Removes the userinfo of every URL quoted in a text, so no reason can echo a username or password. */
const withoutUserinfo = (text: string): string => text.replace(/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/?#@]*@/gi, '$1');

/**
 * `content-schema.json` next to the app (contract §4): the app URL without query, hash and userinfo; a last path
 * segment that names a file (contains a `.`) is dropped, otherwise the path gets a trailing `/`.
 * `https://x.org/ftm?x=1` → `https://x.org/ftm/content-schema.json`; `https://x.org/a/b.html` →
 * `https://x.org/a/content-schema.json`.
 */
export function schemaUrlOf(appUrl: string): string {
  const base = new URL(appUrl);
  base.search = '';
  base.hash = '';
  base.username = '';
  base.password = '';
  const lastSegment = base.pathname.slice(base.pathname.lastIndexOf('/') + 1);
  if (lastSegment.includes('.')) base.pathname = base.pathname.slice(0, base.pathname.length - lastSegment.length);
  else if (!base.pathname.endsWith('/')) base.pathname = `${base.pathname}/`;
  return new URL(SCHEMA_FILE, base).href;
}

const MB = 1024 * 1024;
const sizeLabel = (bytes: number): string => (bytes % MB === 0 ? `${String(bytes / MB)} MB` : `${String(bytes)} bytes`);

/**
 * Node's fetch reports network problems as "fetch failed" with the reason in `cause`. A host with several addresses
 * (`localhost`: IPv6 and IPv4) gives an AggregateError with an empty message, so its first attempt is named instead;
 * a cause with neither is named by its `code`.
 */
const causeText = (cause: Error): string => {
  if (cause.message !== '') return cause.message;
  const attempt: unknown = cause instanceof AggregateError ? cause.errors[0] : undefined;
  if (attempt instanceof Error && attempt.message !== '') return attempt.message;
  const code: unknown = (cause as { code?: unknown }).code;
  return typeof code === 'string' ? code : cause.name;
};

const describe = (error: unknown): string => {
  if (!(error instanceof Error)) return String(error);
  const { cause } = error;
  return cause instanceof Error ? `${error.message}: ${causeText(cause)}` : error.message;
};

/** Reads at most `maxBytes`; a longer body is cancelled as soon as it passes the cap. */
async function readCapped(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return '';
  const reader: ReadableStreamDefaultReader<Uint8Array> = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new SchemaFetchError(`the schema is larger than ${sizeLabel(maxBytes)}`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

const parseObject = (text: string): Record<string, unknown> => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new SchemaFetchError('the response is not valid JSON');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new SchemaFetchError('the response is not a JSON object');
  }
  return parsed as Record<string, unknown>;
};

/** The real fetcher, over the platform `fetch`. */
export function createHttpSchemaFetcher({
  fetch = globalThis.fetch,
  timeoutMs = SCHEMA_FETCH_TIMEOUT_MS,
  maxBytes = MAX_SCHEMA_BYTES,
  maxRedirects = MAX_SCHEMA_REDIRECTS,
}: HttpSchemaFetcherOptions = {}): SchemaFetcher {
  const fetchFrom = async (start: URL, signal: AbortSignal): Promise<Record<string, unknown>> => {
    let current = start;
    for (let redirects = 0; ; redirects += 1) {
      const response = await fetch(current.href, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        redirect: 'manual',
        credentials: 'omit',
        signal,
      });
      if (REDIRECT_STATUSES.has(response.status)) {
        await response.body?.cancel();
        if (redirects >= maxRedirects) throw new SchemaFetchError(`more than ${String(maxRedirects)} redirects`);
        const location = response.headers.get('location');
        if (location === null) {
          throw new SchemaFetchError(`a redirect (HTTP ${String(response.status)}) without a Location header`);
        }
        let next: URL;
        try {
          next = new URL(location, current);
        } catch {
          throw new SchemaFetchError('a redirect to an invalid URL');
        }
        if (!isHttp(next)) throw new SchemaFetchError(`a redirect to a non-http(s) URL (${next.protocol})`);
        // Never named: the URL holds the credentials.
        if (hasCredentials(next)) throw new SchemaFetchError('redirected to a URL with credentials');
        current = next;
        continue;
      }
      if (response.status < 200 || response.status > 299) {
        await response.body?.cancel();
        throw new SchemaFetchError(`HTTP ${String(response.status)}`);
      }
      const declared = Number(response.headers.get('content-length') ?? Number.NaN);
      if (declared > maxBytes) {
        await response.body?.cancel();
        throw new SchemaFetchError(`the schema is larger than ${sizeLabel(maxBytes)}`);
      }
      return parseObject(await readCapped(response, maxBytes));
    }
  };

  return async (url) => {
    let start: URL;
    try {
      start = new URL(url);
    } catch {
      throw new SchemaFetchError('not an http(s) URL');
    }
    if (!isHttp(start)) throw new SchemaFetchError('not an http(s) URL');
    if (hasCredentials(start)) throw new SchemaFetchError('a URL with credentials');
    const signal = AbortSignal.timeout(timeoutMs);
    try {
      return await fetchFrom(start, signal);
    } catch (error: unknown) {
      if (error instanceof SchemaFetchError) throw error;
      if (signal.aborted) throw new SchemaFetchError(`no answer within ${String(timeoutMs / 1000)} s`);
      throw new SchemaFetchError(`the request failed (${withoutUserinfo(describe(error))})`);
    }
  };
}
