import type { ClaimResult, UploadClaimsRepository } from './content-items.claims.repository';

/** A pending claim older than this is treated as abandoned (the POC's stale-claim TTL). */
export const STALE_CLAIM_MS = 15 * 60 * 1000;

interface Claim {
  owner: string;
  claimedAt: Date;
  done: { itemId: string; fingerprint: string } | null;
}

/** In-memory claims; synchronous inside each call, so two racing requests cannot both claim a key. */
export function createMockUploadClaimsRepository(): UploadClaimsRepository {
  const claims = new Map<string, Claim>();

  return {
    claim: (key, owner, now): Promise<ClaimResult> => {
      const existing = claims.get(key);
      if (existing?.done) return Promise.resolve({ status: 'done', ...existing.done });
      if (existing && now.getTime() - existing.claimedAt.getTime() < STALE_CLAIM_MS) {
        return Promise.resolve({ status: 'pending' });
      }
      claims.set(key, { owner, claimedAt: now, done: null });
      return Promise.resolve({ status: 'claimed' });
    },

    holds: (key, owner) => {
      const existing = claims.get(key);
      return Promise.resolve(existing?.owner === owner && existing.done === null);
    },

    complete: (key, owner, itemId, fingerprint) => {
      const existing = claims.get(key);
      if (existing?.owner !== owner || existing.done) return Promise.resolve(false);
      existing.done = { itemId, fingerprint };
      return Promise.resolve(true);
    },

    release: (key, owner) => {
      if (claims.get(key)?.owner === owner && !claims.get(key)?.done) claims.delete(key);
      return Promise.resolve();
    },
  };
}
