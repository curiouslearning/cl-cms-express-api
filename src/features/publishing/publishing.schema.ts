import { sql } from 'drizzle-orm';
import { boolean, check, integer, json, pgTable, text } from 'drizzle-orm/pg-core';
import { instant } from '@/shared/db/columns';

/**
 * The old publishing model's delivery state: one row (`id = 1`). Nothing reads or writes it since Git Issue #45. The
 * definition stays until the table is exported and dropped in a later release: without it, the next
 * `npm run db:generate` would write a migration that drops the table (`migrations.service.feature`).
 */
export const publishingStateTable = pgTable(
  'publishing_state',
  {
    id: integer('id').primaryKey(),
    cmsBucket: json('cms_bucket').notNull(),
    publicBucket: json('public_bucket').notNull(),
    baseUrl: text('base_url').notNull(),
    publicBaseUrl: text('public_base_url').notNull(),
    cdnEnabled: boolean('cdn_enabled').notNull(),
    lastPublishAt: instant('last_publish_at'),

    rebuildState: text('rebuild_state').notNull(),
    rebuildRunning: boolean('rebuild_running').notNull(),
    rebuildScheduled: boolean('rebuild_scheduled').notNull(),
    rebuildMode: text('rebuild_mode'),
    rebuildPhase: text('rebuild_phase'),
    rebuildCurrentItem: text('rebuild_current_item'),
    rebuildPendingReasons: json('rebuild_pending_reasons').notNull(),
    rebuildRequestId: integer('rebuild_request_id').notNull(),
    rebuildCompletionId: integer('rebuild_completion_id').notNull(),
    rebuildStartedAt: instant('rebuild_started_at'),
    rebuildFinishedAt: instant('rebuild_finished_at'),
    rebuildError: text('rebuild_error'),
    rebuildLastResult: json('rebuild_last_result'),

    publishState: text('publish_state').notNull(),
    publishRunning: boolean('publish_running').notNull(),
    publishIntendedRevision: integer('publish_intended_revision').notNull(),
    publishRepresentedRevision: integer('publish_represented_revision').notNull(),
    publishRunningRevision: integer('publish_running_revision'),
    publishStartedAt: instant('publish_started_at'),
    publishFinishedAt: instant('publish_finished_at'),
    publishFailedAt: instant('publish_failed_at'),
    publishError: text('publish_error'),
    publishLastResult: json('publish_last_result'),
  },
  (table) => [check('publishing_state_single_row', sql`${table.id} = 1`)],
);
