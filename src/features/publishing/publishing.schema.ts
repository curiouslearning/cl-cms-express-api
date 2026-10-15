import { sql } from 'drizzle-orm';
import { boolean, check, integer, json, pgTable, text } from 'drizzle-orm/pg-core';
import { instant } from '@/shared/db/columns';
import type {
  BucketInfo,
  PublishSummary,
  RebuildMode,
  RebuildStateName,
  RebuildSummary,
} from './publishing.types';

/**
 * The publisher's delivery state: one row (`id = 1`). Dates are columns so they stay exact `Date` values; nested
 * results are `json` (research R8).
 */
export const publishingStateTable = pgTable(
  'publishing_state',
  {
    id: integer('id').primaryKey(),
    cmsBucket: json('cms_bucket').$type<BucketInfo>().notNull(),
    publicBucket: json('public_bucket').$type<BucketInfo>().notNull(),
    baseUrl: text('base_url').notNull(),
    publicBaseUrl: text('public_base_url').notNull(),
    cdnEnabled: boolean('cdn_enabled').notNull(),
    lastPublishAt: instant('last_publish_at'),

    rebuildState: text('rebuild_state').$type<RebuildStateName>().notNull(),
    rebuildRunning: boolean('rebuild_running').notNull(),
    rebuildScheduled: boolean('rebuild_scheduled').notNull(),
    rebuildMode: text('rebuild_mode').$type<RebuildMode>(),
    rebuildPhase: text('rebuild_phase'),
    rebuildCurrentItem: text('rebuild_current_item'),
    rebuildPendingReasons: json('rebuild_pending_reasons').$type<string[]>().notNull(),
    rebuildRequestId: integer('rebuild_request_id').notNull(),
    rebuildCompletionId: integer('rebuild_completion_id').notNull(),
    rebuildStartedAt: instant('rebuild_started_at'),
    rebuildFinishedAt: instant('rebuild_finished_at'),
    rebuildError: text('rebuild_error'),
    rebuildLastResult: json('rebuild_last_result').$type<RebuildSummary>(),

    publishState: text('publish_state').$type<'idle' | 'running' | 'succeeded' | 'failed'>().notNull(),
    publishRunning: boolean('publish_running').notNull(),
    publishIntendedRevision: integer('publish_intended_revision').notNull(),
    publishRepresentedRevision: integer('publish_represented_revision').notNull(),
    publishRunningRevision: integer('publish_running_revision'),
    publishStartedAt: instant('publish_started_at'),
    publishFinishedAt: instant('publish_finished_at'),
    publishFailedAt: instant('publish_failed_at'),
    publishError: text('publish_error'),
    publishLastResult: json('publish_last_result').$type<PublishSummary>(),
  },
  (table) => [check('publishing_state_single_row', sql`${table.id} = 1`)],
);
