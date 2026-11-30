// Public types of the revisions feature (spec 032, CLT-209): what the routes send back and what a revision stores.

/** A publish attempt's state. Only `running → published | failed` happens, by conditional updates (research R2). */
export const REVISION_STATES = ['running', 'published', 'failed'] as const;
export type RevisionState = (typeof REVISION_STATES)[number];

/** One generated v2 file: its bucket path and its parsed JSON (key order kept; spec 032 research R5). */
export interface RevisionFile {
  path: string;
  json: unknown;
}

export interface RevisionSummary {
  languageCount: number;
  appCount: number;
}

export interface RevisionWarning {
  code: 'CDN_PURGE_FAILED';
  message: string;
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
