/**
 * Port to the CDN in front of the public content bucket (spec 032): asks it to drop its cached copies of some bucket
 * paths, so app users get new files before their cache time runs out. A rejection's message must be safe to log. The
 * Cloudflare purger does the work once its settings exist (Git Issue #49); until then the no-op below is used.
 */
export interface CdnPurger {
  purge: (paths: readonly string[]) => Promise<void>;
}

/** A purger that does nothing (no CDN set up: the files' 60-second cache time bounds staleness). */
export const createNoopCdnPurger = (): CdnPurger => ({ purge: () => Promise.resolve() });
