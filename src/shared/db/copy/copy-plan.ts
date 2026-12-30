import type { Row } from './tables';

/**
 * What the content copy moves (spec 084, Git Issue #84): the tables, in load order (a parent before its children), how
 * each row belongs to a language, and which columns hold keys of the private uploads store. Every other table of the
 * schema is in LEFT_BEHIND with its reason; a test fails when a table is in neither list, so a new table forces a
 * decision. This list is the reviewable record of what moves; it holds no feature's business rules.
 */

/** How a row belongs to a language: its own column, its parent row's language, or none. */
export type LanguageLink = { column: string } | { parent: string; via: string } | null;

export interface MovedTable {
  name: string;
  language: LanguageLink;
  /** Columns holding uploads-store keys (null when the row has no file). */
  files: readonly string[];
  /**
   * Set on records of what was served (Git Issue #39): a row whose language is no longer in `languages` stays behind and
   * is reported, as nothing on the target could lead to it, and a file only such rows point to may be gone (the image
   * before versions wrote over or removed it): a warning, not a refusal.
   */
  history?: true;
}

export const MOVED_TABLES: readonly MovedTable[] = [
  { name: 'languages', language: { column: 'code' }, files: [] },
  { name: 'graphemes', language: { column: 'language_code' }, files: ['image_key'] },
  { name: 'phonemes', language: { column: 'language_code' }, files: [] },
  { name: 'grapheme_sounds', language: { parent: 'graphemes', via: 'grapheme_id' }, files: ['audio_key'] },
  { name: 'words', language: { column: 'language_code' }, files: ['audio_key'] },
  { name: 'word_segments', language: { parent: 'words', via: 'word_id' }, files: [] },
  { name: 'syllables', language: { column: 'language_code' }, files: ['audio_key'] },
  { name: 'sentences', language: { column: 'language_code' }, files: ['audio_key'] },
  { name: 'ui_texts', language: { column: 'language_code' }, files: ['audio_key'] },
  { name: 'library_assets', language: { column: 'language_code' }, files: [] },
  { name: 'library_snapshots', language: { column: 'language_code' }, files: [] },
  { name: 'library_snapshot_items', language: { parent: 'library_snapshots', via: 'snapshot_id' }, files: [] },
  // Git Issue #39: every recording that was served, with its file, and what a grapheme's audio fingerprint was made of,
  // so a moved snapshot still leads to the recordings it pointed at.
  { name: 'library_audio_versions', language: { column: 'language_code' }, files: ['object_key'], history: true },
  { name: 'library_grapheme_audio', language: { column: 'language_code' }, files: [], history: true },
  // Git Issue #40: who reviewed what; the assets and versions the rows name move with their ids.
  { name: 'library_reviews', language: { column: 'language_code' }, files: [], history: true },
  { name: 'engine_slugs', language: null, files: [] },
  { name: 'core_slugs', language: null, files: [] },
  { name: 'engines', language: null, files: [] },
  { name: 'cores', language: null, files: [] },
  // The requirement lists of engines and books and their activations (Git Issue #105, finding (c)): no language, no
  // files; the copied `seq` keeps the activation order, so the active version on the target is the source's.
  { name: 'engine_requirement_versions', language: null, files: [] },
  { name: 'requirement_activations', language: null, files: [] },
  { name: 'content_items', language: { column: 'lang_code' }, files: ['storage_key', 'icon_storage_key'] },
  { name: 'content_item_versions', language: { column: 'lang_code' }, files: [] },
  { name: 'apps', language: null, files: [] },
  { name: 'app_schema_versions', language: null, files: [] },
  { name: 'app_schema_activations', language: null, files: [] },
  { name: 'app_contents', language: { column: 'lang_code' }, files: [] },
  { name: 'app_content_versions', language: { parent: 'app_contents', via: 'content_id' }, files: [] },
  { name: 'app_content_references', language: { parent: 'app_contents', via: 'content_id' }, files: [] },
  { name: 'language_app_overrides', language: { column: 'lang_code' }, files: [] },
  // #121 T027: the manifests (every purpose) and their games, after the content items they pin and the old choices the
  // previous image still reads. On a copied target they are the source's; its start-up step makes none for them.
  { name: 'game_manifests', language: { column: 'lang_code' }, files: [] },
  { name: 'game_manifest_entries', language: { parent: 'game_manifests', via: 'manifest_id' }, files: [] },
  // Git Issue #65: the groups, closed ones too (their codes stay taken), and the manifest each gets per language, after
  // the manifests. What a group lists for a language left behind stays behind; the group itself moves.
  { name: 'groups', language: null, files: [] },
  { name: 'group_manifests', language: { column: 'lang_code' }, files: [] },
];

/** Whether a missing file of this table is a warning only: no asset serves it now. */
export const isHistory = (table: string): boolean => MOVED_TABLES.find((moved) => moved.name === table)?.history === true;

/** Every table the copy leaves behind, with the reason (Git Issue #84 "Does not move"). */
export const LEFT_BEHIND: Readonly<Record<string, string>> = {
  users: 'the allowlist and test users: staff are invited on prod by hand',
  sessions: 'sign-in sessions',
  mcp_tokens: 'MCP tokens (credentials)',
  mcp_oauth_clients: 'Claude connector OAuth clients (credentials)',
  mcp_oauth_codes: 'Claude connector OAuth codes (credentials)',
  mcp_oauth_grants: 'Claude connector OAuth grants (credentials)',
  upload_claims: 'upload bookkeeping (idempotency keys)',
  pending_pack_deletions: 'upload bookkeeping (deleted versions still to clean)',
  app_schema_proposals: 'upload bookkeeping (schemas uploaded games proposed, Git Issue #119): an admin saves them on each environment',
  previews: 'short-lived preview tokens',
  revisions: 'publish history: prod publishes its own first revision',
  publishing_state: 'old-model delivery status',
  manifests: 'old-model curated manifests',
  game_manifest_steps: "the manifests' one-time start-up steps (#121 T042): each environment records its own",
  audit_entries: 'the audit log (Git Issue #63): who published on the source; each environment keeps its own',
  app_content_drafts:
    'drafts of gameplay documents written with a token (Git Issue #120): never live, waiting for review on the source; each environment reviews its own',
  review_assignments: 'who is asked to review what by when (Git Issue #62): they name people, who are not copied; the states they set move with the reviews',
  review_assignment_checks: 'what was answered in a review assignment (Git Issue #62): stays with its assignment',
  library_media_drafts:
    'pictures and recordings written with a token (Git Issue #83): never served, waiting for review on the source; each environment reviews its own',
};

/** The public content store's keys of a content item's pack (a prefix) and icon (spec 028). */
export const packPrefix = (itemId: string): string => `static/packs/${itemId}/`;
export const iconKey = (itemId: string): string => `static/icons/${itemId}.png`;

const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);

export interface LanguageResolver {
  /** Records a table's rows (by `id`) so its children can find their language. */
  remember: (table: string, rows: readonly Row[]) => void;
  /** The row's language code, or null when it belongs to none (or its parent is unknown). */
  languageOf: (table: string, row: Row) => string | null;
}

/** Resolves rows' languages table by table, in plan order (parents are remembered before their children are asked). */
export function createLanguageResolver(): LanguageResolver {
  const byTable = new Map<string, Map<string, string | null>>();
  const languageOf = (table: string, row: Row): string | null => {
    const link = MOVED_TABLES.find((moved) => moved.name === table)?.language ?? null;
    if (link === null) return null;
    if ('column' in link) return text(row[link.column]);
    const parentId = text(row[link.via]);
    return parentId === null ? null : (byTable.get(link.parent)?.get(parentId) ?? null);
  };
  return {
    remember: (table, rows) => {
      const languages = new Map<string, string | null>();
      for (const row of rows) {
        const id = text(row['id']);
        if (id !== null) languages.set(id, languageOf(table, row));
      }
      byTable.set(table, languages);
    },
    languageOf,
  };
}
