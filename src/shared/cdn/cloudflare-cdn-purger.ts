import { z } from 'zod';
import type { Logger } from '@/shared/http/logging';
import { createNoopCdnPurger, type CdnPurger } from './cdn-purger';

/**
 * The Cloudflare purger (Git Issue #49): purge by URL, `POST /zones/{zone_id}/purge_cache` with `{"files": [...]}`
 * (https://developers.cloudflare.com/api/resources/cache/methods/purge/). Every error it throws is safe to log: it names
 * the request, the HTTP status and Cloudflare's numeric error codes, never the token or the provider's own text.
 */
export interface CloudflarePurgeSettings {
  zoneId: string | undefined;
  /** A secret: it goes into the Authorization header and nowhere else. */
  token: string | undefined;
  /** The public base of the content files, with one trailing slash: URL = base + path. */
  publicBaseUrl: string | undefined;
}

/** URLs per request: the limit of every plan below Enterprise. */
const BATCH = 100;
const TIMEOUT_MS = 10_000;

const answerSchema = z.object({
  success: z.boolean(),
  errors: z.array(z.object({ code: z.number() })).optional(),
});

/**
 * The no-op until all three settings exist. Built once at start-up, where it warns when only one of the two Cloudflare
 * settings is there (most likely a forgotten one).
 */
export const createCdnPurger = (
  { zoneId, token, publicBaseUrl }: CloudflarePurgeSettings,
  { fetch: send = fetch, timeoutMs = TIMEOUT_MS, logger }: { fetch?: typeof fetch; timeoutMs?: number; logger?: Pick<Logger, 'warn'> } = {},
): CdnPurger => {
  if ((zoneId === undefined) !== (token === undefined)) {
    // Names only: the values, the token among them, are never logged.
    logger?.warn('the CDN purge is off: a Cloudflare setting is missing', {
      missing: zoneId === undefined ? 'CLOUDFLARE_ZONE_ID' : 'CLOUDFLARE_CACHE_PURGE_TOKEN',
    });
  }
  if (zoneId === undefined || token === undefined || publicBaseUrl === undefined) return createNoopCdnPurger();
  const endpoint = `https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(zoneId)}/purge_cache`;

  /** What went wrong with one request, or undefined. */
  const request = async (files: string[]): Promise<string | undefined> => {
    const signal = AbortSignal.timeout(timeoutMs);
    try {
      const response = await send(endpoint, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ files }),
        redirect: 'error',
        signal,
      });
      const answer = answerSchema.safeParse(await response.json().catch(() => undefined));
      if (response.ok && answer.success && answer.data.success) return undefined;
      const codes = answer.success ? (answer.data.errors ?? []).map((error) => error.code) : [];
      return `status ${String(response.status)}${codes.length === 0 ? '' : `, error codes ${codes.join(', ')}`}`;
    } catch {
      // The thrown error is dropped: it may quote the request, token included.
      return signal.aborted ? 'no answer in time' : 'the request failed';
    }
  };

  return {
    purge: async (paths) => {
      const urls = paths.map((path) => `${publicBaseUrl}${path}`);
      const total = Math.ceil(urls.length / BATCH);
      // One after the other, stopping at the first failure: no retry and no storm.
      for (let index = 0; index < total; index += 1) {
        const problem = await request(urls.slice(index * BATCH, (index + 1) * BATCH));
        if (problem !== undefined) {
          throw new Error(`Cloudflare purge: request ${String(index + 1)} of ${String(total)}: ${problem}`);
        }
      }
    },
  };
};
