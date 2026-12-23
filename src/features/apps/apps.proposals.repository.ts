import type { appSchemaProposalsTable } from './apps.schema';

/** An app's schema proposal (the table row, Git Issue #119). */
export type SchemaProposalRecord = typeof appSchemaProposalsTable.$inferSelect;

/**
 * Schema proposals, one per app. Implementations: `apps.proposals.repository.mock.ts` and
 * `apps.proposals.repository.postgres.ts`; both pass `__tests__/apps.proposals.repository.feature`.
 */
export interface SchemaProposalsRepository {
  /** The app's proposal, if any. */
  find: (appId: string) => Promise<SchemaProposalRecord | undefined>;
  /** Stores the app's proposal, replacing the one before. */
  put: (row: SchemaProposalRecord) => Promise<void>;
  /**
   * Forgets the app's proposal; whether there was one. With `contentItemId`, only the proposal of that upload, in one
   * step, so a newer upload's proposal is never removed in its place.
   */
  remove: (appId: string, contentItemId?: string) => Promise<boolean>;
}
