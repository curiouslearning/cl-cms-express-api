import { bigint, bigserial, index, integer, pgTable, primaryKey, text } from 'drizzle-orm/pg-core';
import type { Role } from '@/shared/auth/auth';
import { instant } from '@/shared/db/columns';
import type { ContentKind, ContentStatus } from './content-items.types';

/** One uploaded ZIP version. Engine, book and language references are kept consistent by the services. */
export const contentItemsTable = pgTable(
  'content_items',
  {
    id: text('id').primaryKey(),
    kind: text('kind').$type<ContentKind>().notNull(),
    engineSlug: text('engine_slug').notNull(),
    /** "" unless kind is core, or lang under a three-tier engine. */
    bookSlug: text('book_slug').notNull(),
    /** "" unless kind is lang. */
    langCode: text('lang_code').notNull(),
    version: integer('version').notNull(),
    status: text('status').$type<ContentStatus>().notNull(),
    filename: text('filename').notNull(),
    size: bigint('size', { mode: 'number' }).notNull(),
    /** Object-store key of the uploaded ZIP. */
    storageKey: text('storage_key').notNull(),
    /** Object-store key of the PNG icon (language packs only). */
    iconStorageKey: text('icon_storage_key'),
    versionNotes: text('version_notes').notNull(),
    uploadedBy: text('uploaded_by'),
    promotedBy: text('promoted_by'),
    promotedAt: instant('promoted_at'),
    demotedBy: text('demoted_by'),
    demotedAt: instant('demoted_at'),
    /** Historical: set on every promotion and never cleared, for the publish change report. */
    lastPromotedBy: text('last_promoted_by'),
    lastPromotedAt: instant('last_promoted_at'),
    createdAt: instant('created_at').notNull(),
    /** Sum of the extracted pack's file sizes (after the rewrites); null = not extracted (rows from before spec 028). */
    packBytes: bigint('pack_bytes', { mode: 'number' }),
    /** Number of files in the extracted pack; null = not extracted. */
    packFileCount: integer('pack_file_count'),
    /** Byte length of the icon in the content store (language packs with an icon only). */
    iconBytes: integer('icon_bytes'),
    /** SHA-256 of that icon, 64 lowercase hex. */
    iconSha256: text('icon_sha256'),
    /** SHA-256 of the uploaded ZIP, 64 lowercase hex (Git Issue #58); null = not recorded (rows from before it). */
    sha256: text('sha256'),
    /** The role the upload was made with (an `upload` token acts as a contributor); null = not recorded. */
    uploadedRole: text('uploaded_role').$type<Role>(),
    /** Insertion order: items created at the same moment keep the mock's order. */
    seq: bigserial('seq', { mode: 'number' }).notNull(),
  },
  (table) => [
    index('content_items_logical_key_idx').on(table.kind, table.engineSlug, table.bookSlug, table.langCode),
  ],
);

/** The highest version handed out per logical item, so concurrent uploads never get the same version. */
export const contentItemVersionsTable = pgTable(
  'content_item_versions',
  {
    kind: text('kind').$type<ContentKind>().notNull(),
    engineSlug: text('engine_slug').notNull(),
    bookSlug: text('book_slug').notNull(),
    langCode: text('lang_code').notNull(),
    lastVersion: integer('last_version').notNull(),
  },
  (table) => [primaryKey({ columns: [table.kind, table.engineSlug, table.bookSlug, table.langCode] })],
);

/** Upload idempotency claims (POC `upload_idempotency`): pending until `item_id` and `fingerprint` are set. */
export const uploadClaimsTable = pgTable('upload_claims', {
  /** The idempotency key, scoped to its caller. */
  key: text('key').primaryKey(),
  /** The request holding the claim. */
  owner: text('owner').notNull(),
  claimedAt: instant('claimed_at').notNull(),
  itemId: text('item_id'),
  fingerprint: text('fingerprint'),
});

/**
 * Deleted versions whose public files (`static/packs/<id>/`, `static/icons/<id>.png`) are not all deleted yet (spec
 * 035, CLT-213 AC11): kept while a recent revision uses them, or a delete failed. The superseded clean-up deletes them
 * once no revision in the last 10 uses them. No foreign key: the content item row is already gone.
 */
export const pendingPackDeletionsTable = pgTable('pending_pack_deletions', {
  itemId: text('item_id').primaryKey(),
  deletedBy: text('deleted_by').notNull(),
  deletedAt: instant('deleted_at').notNull(),
});
