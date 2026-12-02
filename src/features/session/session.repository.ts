import type { sessionsTable } from './session.schema';

/** A signed-in session: the table row (constitution II). */
export type SessionRecord = typeof sessionsTable.$inferSelect;

/**
 * Data-access port for signed-in browser sessions. Implementations: `session.repository.mock.ts` and
 * `session.repository.postgres.ts`; both pass `__tests__/session.repository.feature`.
 */
export interface SessionsRepository {
  /** Stores the session; an existing session with the same id is replaced. */
  insert: (row: SessionRecord) => Promise<SessionRecord>;
  findById: (id: string) => Promise<SessionRecord | undefined>;
  deleteById: (id: string) => Promise<boolean>;
  /** Deletes every session of the email (any case): a removed user is signed out everywhere (spec 037-user-ids). */
  deleteByEmail: (email: string) => Promise<void>;
}
