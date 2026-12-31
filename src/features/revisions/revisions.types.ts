// Public types of the revisions feature (spec 032, CLT-209): what the routes send back and what a revision stores.
import type { AppProblem } from '@/features/language-apps';
import type { AppAssetUse } from '@/features/language-assets';
import type { LibraryProvenance } from '@/features/library';
import type { PackKind } from '@/features/v2-format';

/** A publish attempt's state. Only `running → published | failed` happens, by conditional updates (research R2). */
export const REVISION_STATES = ['running', 'published', 'failed'] as const;
export type RevisionState = (typeof REVISION_STATES)[number];

/** One generated v2 file: its bucket path and its parsed JSON (key order kept; spec 032 research R5). */
export interface RevisionFile {
  path: string;
  json: unknown;
}

/** The manifest a language file was made from (#121 FR-019): filled from pull request 2 of #121 on. */
export interface RevisionManifestRef {
  langCode: string;
  manifestId: string;
  version: number;
}

/**
 * What one written language file was made from (Git Issue #58, R-66): the library snapshot, the assets each of its games
 * uses, and the review states of that moment. The audio fingerprints are in the snapshot, which never changes.
 */
export interface RevisionProvenance extends LibraryProvenance {
  langCode: string;
  apps: AppAssetUse[];
}

export interface RevisionSummary {
  languageCount: number;
  appCount: number;
}

export interface RevisionWarning {
  /**
   * `RESTORED_INACTIVE_LANGUAGE`: a rollback put back a language that is not active in the CMS now (spec 036 I10).
   * `PROVENANCE_NOT_RECORDED`: published, but what the language, or one of its games, was made from is not known (#58).
   */
  code: 'CDN_PURGE_FAILED' | 'RESTORED_INACTIVE_LANGUAGE' | 'PROVENANCE_NOT_RECORDED';
  message: string;
  /** The language it is about; not for `CDN_PURGE_FAILED`. */
  langCode?: string;
}

/** Why a revision failed: the same code and details the failed request answered with. */
export interface RevisionError {
  code: string;
  message: string;
  details?: unknown;
}

/** A revision as the API returns it. */
export interface Revision {
  number: number;
  state: RevisionState;
  startedBy: string;
  startedAt: string;
  finishedAt: string | null;
  summary: RevisionSummary | null;
  warnings: RevisionWarning[];
  /** The revision a rollback put back (spec 036); null for a publish. */
  rollbackOf: number | null;
  /**
   * #121 FR-019: the manifest (and its version) each language file was made from, in file order; a rollback records
   * its target's. Absent for revisions published before #121 pull request 2 and for failed ones.
   */
  manifests?: RevisionManifestRef[];
}

/** A revision in the history (spec 036): its error's code and message when it failed, never the stored details. */
export interface RevisionListItem extends Revision {
  error: { code: string; message: string } | null;
}

/** `GET /api/revisions`: one page, highest number first. */
export interface RevisionList {
  items: RevisionListItem[];
  total: number;
  limit: number;
  offset: number;
}

/** `GET /api/revisions/{number}`: the files in write order; `json` only when an admin asks for it (spec 036 I1). */
export interface RevisionDetail extends RevisionListItem {
  files: { path: string; json?: unknown }[];
}

/** A publish that is running (started less than 10 minutes ago). */
export interface RunningRevision {
  number: number;
  startedBy: string;
  startedAt: string;
  /** When the 10-minute rule frees the slot: `startedAt` + 10 minutes. */
  releasesAt: string;
}

/** `GET /api/revisions/live`. */
export interface LiveRevision {
  live: Revision | null;
  running: RunningRevision | null;
}

/** A referenced file that is not in the content bucket (a 422 `MISSING_FILES` entry). */
export interface MissingFile {
  path: string;
  kind: 'lang-pack' | 'engine-pack' | 'core-pack' | 'icon';
  langCode: string;
  appId: string;
  engine: string;
  /** The pack the file belongs to; for an icon, the language pack's id. */
  packId: string;
}

/** One issue of a 422 `V2_INVALID_FILE`: `langCode` only when the failing file is a language file. */
export interface InvalidFileIssue {
  field: string;
  message: string;
  langCode?: string;
}

// Preview (spec 036, CLT-220) ---------------------------------------------------------------------------------------

/** How a language or an app differs between the live files and the files a publish would write. */
export type ChangeKind = 'added' | 'dropped' | 'changed';

/** Why a published language would leave the index (spec 036 I6). */
export type DropReason = 'not-active' | 'no-visible-apps' | 'deleted' | 'manifest-in-development';

/** One side of a pack change: the content item id and, when the CMS still has it, its version (spec 036 I7). */
export interface PackSide {
  id: string;
  version: number | null;
}

/** The pack of one kind that an app uses changed; `from` or `to` is null when the app had or has no pack of that kind. */
export interface PackChange {
  kind: PackKind;
  from: PackSide | null;
  to: PackSide | null;
}

export interface AppChange {
  appId: string;
  /** The title app users get (the old one for a dropped app). */
  title: string;
  change: ChangeKind;
  titleChange: { from: string; to: string } | null;
  packs: PackChange[];
  /** Other fields that changed: `engine`, `book`, `url`, `orientation`, `userType`, `cacheable`, `icon` (I5). */
  fields: string[];
}

export interface LanguageChange {
  langCode: string;
  change: ChangeKind;
  /** Only for a dropped language. */
  reason: DropReason | null;
  /** Index fields that changed (`name`, `nativeName`, `englishName`, `script`, `direction`) and `assets` (I5). */
  fields: string[];
  /** Added, dropped and changed apps: new order first, then the dropped ones. */
  apps: AppChange[];
  /** The full old and new app order, when the apps on both sides are in a different order. */
  order: { from: string[]; to: string[] } | null;
}

/** An app switched on in an active language that cannot be published, and why (spec 036 AC4, I4). */
export interface PreviewProblem {
  langCode: string;
  appId: string;
  problem: AppProblem;
}

/** One pack of an app whose pinned version differs from the live (rolled-back) files (#121 FR-026). */
export interface RollbackWarningPack {
  kind: PackKind;
  live: PackSide | null;
  pinned: PackSide;
}

/**
 * #121 FR-026 (research R16): the live revision is a rollback, and publishing now sends the manifests' current pins
 * again. Lists each app present on both sides whose pinned packs differ from the live files, by language code then the
 * language file's order, at most `ROLLBACK_WARNING_MAX_APPS` (`appsTotal` counts them all). It informs; Publish never
 * refuses because of it.
 */
export interface RollbackWarning {
  code: 'REPUBLISHES_CURRENT_PINS';
  liveRevision: number;
  rollbackOf: number;
  message: string;
  apps: { langCode: string; appId: string; title: string; packs: RollbackWarningPack[] }[];
  appsTotal: number;
}

/** `GET /api/revisions/preview`: what a publish now would change; nothing is written or recorded. */
export interface RevisionPreview {
  /** The live revision compared against; null before the first publish. */
  comparedTo: { number: number; rollbackOf: number | null } | null;
  /** What a publish now would publish. */
  summary: RevisionSummary;
  /** At least one language would be published and something changed (spec 036 I8). */
  anythingToPublish: boolean;
  changes: LanguageChange[];
  problems: PreviewProblem[];
  /** #121: only when the live revision is a rollback and some app's pins differ from the live files. */
  rollbackWarning?: RollbackWarning;
}
