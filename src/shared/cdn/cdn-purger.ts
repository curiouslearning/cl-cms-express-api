/**
 * Port to the CDN in front of the public content bucket (spec 032): asks it to drop its cached copies of some bucket
 * paths, so app users get new files before their cache time runs out. The real purge is CLT-216; until then the
 * server uses the no-op below.
 */
export interface CdnPurger {
  purge: (paths: readonly string[]) => Promise<void>;
}

/** A purger that does nothing (no CDN yet; the files' 60-second cache time bounds staleness). */
export const createNoopCdnPurger = (): CdnPurger => ({ purge: () => Promise.resolve() });
