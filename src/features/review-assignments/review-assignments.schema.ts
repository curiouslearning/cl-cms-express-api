import { date, index, integer, pgTable, text, unique } from 'drizzle-orm/pg-core';
import { instant } from '@/shared/db/columns';
import type { AssignmentKind, CheckSubject, Checklist, Verdict } from './review-assignments.types';

/**
 * Review assignments (Git Issue #62, R-65): a range of a language's assets that one person is asked to review by a date.
 * No row is deleted, except with its language. No foreign keys.
 */
export const reviewAssignmentsTable = pgTable(
  'review_assignments',
  {
    id: text('id').primaryKey(),
    kind: text('kind').$type<AssignmentKind>().notNull(),
    languageCode: text('language_code').notNull(),
    title: text('title').notNull(),
    checklist: text('checklist').$type<Checklist>().notNull(),
    /** `users.id`. */
    reviewerId: text('reviewer_id').notNull(),
    /** A day, `YYYY-MM-DD`. */
    dueOn: date('due_on', { mode: 'string' }).notNull(),
    createdAt: instant('created_at').notNull(),
    /** Email; a token's owner. */
    createdBy: text('created_by').notNull(),
    /** Null while the assignment runs. */
    cancelledAt: instant('cancelled_at'),
    cancelledBy: text('cancelled_by'),
    /** Insertion order: the newest is the highest. */
    seq: integer('seq').generatedAlwaysAsIdentity().notNull(),
  },
  (table) => [index('review_assignments_language_idx').on(table.languageCode), index('review_assignments_reviewer_idx').on(table.reviewerId)],
);

/**
 * The questions of an assignment, made with it: one about an asset's text and one about each recording it had. What was
 * answered here; the states an answer set are in `library_reviews`.
 */
export const reviewAssignmentChecksTable = pgTable(
  'review_assignment_checks',
  {
    id: text('id').primaryKey(),
    assignmentId: text('assignment_id').notNull(),
    /** The asset's place in the assignment, from 1; the same for all its checks. */
    position: integer('position').notNull(),
    /** The check's place among its asset's: the text first, then the recordings in the order of the letter's sounds. */
    place: integer('place').notNull(),
    assetId: text('asset_id').notNull(),
    assetType: text('asset_type').notNull(),
    subject: text('subject').$type<CheckSubject>().notNull(),
    /** The letter's sound a recording check asks about; null for any other. */
    soundId: text('sound_id'),
    /** Null while the check is open. */
    verdict: text('verdict').$type<Verdict>(),
    comment: text('comment'),
    /** The recording version the answer is about (library_audio_versions.id). */
    audioVersionId: text('audio_version_id'),
    answeredAt: instant('answered_at'),
    answeredBy: text('answered_by'),
  },
  (table) => [
    unique('review_assignment_checks_subject_unique').on(table.assignmentId, table.assetId, table.subject, table.soundId).nullsNotDistinct(),
    index('review_assignment_checks_order_idx').on(table.assignmentId, table.position),
  ],
);
