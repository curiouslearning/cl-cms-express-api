/** A pending claim older than this is treated as abandoned (the POC's stale-claim TTL). */
export const STALE_CLAIM_MS = 15 * 60 * 1000;

export type ClaimResult =
  | { status: 'claimed' }
  | { status: 'pending' }
  | { status: 'done'; itemId: string; fingerprint: string };

/**
 * Data-access port for upload idempotency claims (POC `upload_idempotency`). A claim is taken before
 * the request body is read, so a racing retry can never store a second file. Implementations:
 * `content-items.claims.repository.mock.ts` and `content-items.claims.repository.postgres.ts`; both pass
 * `__tests__/content-items.claims.repository.feature`.
 */
export interface UploadClaimsRepository {
  /** `claimed` for a new key (or an abandoned one taken over), `pending` while another request holds it. */
  claim: (key: string, owner: string, now: Date) => Promise<ClaimResult>;
  /** Whether `owner` still holds the (pending) claim, i.e. no stale-claim takeover happened. */
  holds: (key: string, owner: string) => Promise<boolean>;
  /** Marks the key done for `itemId`; resolves false (and changes nothing) unless `owner` still holds it. */
  complete: (key: string, owner: string, itemId: string, fingerprint: string) => Promise<boolean>;
  /** Frees the key after a failed attempt; no-op unless `owner` still holds it. */
  release: (key: string, owner: string) => Promise<void>;
}
