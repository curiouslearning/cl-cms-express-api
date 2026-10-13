import { eq } from 'drizzle-orm';
import type { Database } from '@/shared/db/client';
import { publishingFixtures } from './publishing.fixtures';
import type { DeliveryRecord, PublishingRepository } from './publishing.repository';
import { publishingStateTable } from './publishing.schema';
import { applyPublish, applyRebuild } from './publishing.transitions';

type StateRow = typeof publishingStateTable.$inferSelect;

/** The only row of `publishing_state`. */
const ROW_ID = 1;

const toRow = (record: DeliveryRecord): StateRow => ({
  id: ROW_ID,
  cmsBucket: record.cms,
  publicBucket: record.public,
  baseUrl: record.baseUrl,
  publicBaseUrl: record.publicBaseUrl,
  cdnEnabled: record.cdnEnabled,
  lastPublishAt: record.lastPublishAt,
  rebuildState: record.rebuild.state,
  rebuildRunning: record.rebuild.running,
  rebuildScheduled: record.rebuild.scheduled,
  rebuildMode: record.rebuild.mode,
  rebuildPhase: record.rebuild.phase,
  rebuildCurrentItem: record.rebuild.currentItem,
  rebuildPendingReasons: record.rebuild.pendingReasons,
  rebuildRequestId: record.rebuild.requestId,
  rebuildCompletionId: record.rebuild.completionId,
  rebuildStartedAt: record.rebuild.startedAt,
  rebuildFinishedAt: record.rebuild.finishedAt,
  rebuildError: record.rebuild.error,
  rebuildLastResult: record.rebuild.lastResult,
  publishState: record.publish.state,
  publishRunning: record.publish.running,
  publishIntendedRevision: record.publish.intendedRevision,
  publishRepresentedRevision: record.publish.representedRevision,
  publishRunningRevision: record.publish.runningRevision,
  publishStartedAt: record.publish.startedAt,
  publishFinishedAt: record.publish.finishedAt,
  publishFailedAt: record.publish.failedAt,
  publishError: record.publish.error,
  publishLastResult: record.publish.lastResult,
});

const toRecord = (row: StateRow): DeliveryRecord => ({
  cms: row.cmsBucket,
  public: row.publicBucket,
  baseUrl: row.baseUrl,
  publicBaseUrl: row.publicBaseUrl,
  cdnEnabled: row.cdnEnabled,
  lastPublishAt: row.lastPublishAt,
  rebuild: {
    state: row.rebuildState,
    running: row.rebuildRunning,
    scheduled: row.rebuildScheduled,
    mode: row.rebuildMode,
    phase: row.rebuildPhase,
    currentItem: row.rebuildCurrentItem,
    pendingReasons: row.rebuildPendingReasons,
    requestId: row.rebuildRequestId,
    completionId: row.rebuildCompletionId,
    startedAt: row.rebuildStartedAt,
    finishedAt: row.rebuildFinishedAt,
    error: row.rebuildError,
    lastResult: row.rebuildLastResult,
  },
  publish: {
    state: row.publishState,
    running: row.publishRunning,
    intendedRevision: row.publishIntendedRevision,
    representedRevision: row.publishRepresentedRevision,
    runningRevision: row.publishRunningRevision,
    startedAt: row.publishStartedAt,
    finishedAt: row.publishFinishedAt,
    failedAt: row.publishFailedAt,
    error: row.publishError,
    lastResult: row.publishLastResult,
  },
});

/**
 * Postgres implementation of PublishingRepository; behaves like the mock (publishing.repository.feature). Requests
 * lock the state row, apply the shared rules and write it back in one transaction, so concurrent requests queue.
 * A database without a state row starts from `initial`, the mock's default seed.
 */
export function createPostgresPublishingRepository(
  db: Database,
  initial: () => DeliveryRecord = publishingFixtures,
): PublishingRepository {
  const read = async (tx: Pick<Database, 'select'>, forUpdate: boolean): Promise<DeliveryRecord | undefined> => {
    const query = tx.select().from(publishingStateTable).where(eq(publishingStateTable.id, ROW_ID));
    const [row] = forUpdate ? await query.for('update') : await query;
    return row ? toRecord(row) : undefined;
  };

  /** Runs `change` on the locked state, creating the row first when there is none, and stores the result. */
  const transition = <T>(change: (data: DeliveryRecord) => T): Promise<T> =>
    db.transaction(async (tx) => {
      await tx.insert(publishingStateTable).values(toRow(initial())).onConflictDoNothing();
      const data = await read(tx, true);
      if (!data) throw new Error('publishing_state has no row after it was created');
      const result = change(data);
      await tx.update(publishingStateTable).set(toRow(data)).where(eq(publishingStateTable.id, ROW_ID));
      return result;
    });

  return {
    delivery: async () => (await read(db, false)) ?? transition((data) => data),
    requestRebuild: (request) => transition((data) => applyRebuild(data, request)),
    requestPublish: (request) => transition((data) => applyPublish(data, request)),
  };
}

/** Stores the publisher's initial state unless one is stored already. */
export async function seedPublishing(db: Database, seed: DeliveryRecord = publishingFixtures()): Promise<void> {
  await db.insert(publishingStateTable).values(toRow(seed)).onConflictDoNothing();
}
