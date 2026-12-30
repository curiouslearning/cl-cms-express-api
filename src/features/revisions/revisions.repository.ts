import type { UnitHandle } from '@/shared/data/unit-of-work';
import type { revisionsTable } from './revisions.schema';
import type { RevisionError, RevisionFile, RevisionManifestRef, RevisionProvenance, RevisionSummary, RevisionWarning } from './revisions.types';

/** A stored revision (the table row). */
export type RevisionRecord = typeof revisionsTable.$inferSelect;

/** A revision without its files and provenance: what status reads load (research R2). */
export type RevisionHead = Omit<RevisionRecord, 'files' | 'provenance'>;

/** One page of the history (spec 036): heads, highest number first, and how many revisions there are. */
export interface RevisionPage {
  rows: RevisionHead[];
  total: number;
}

export type StartResult = { started: true; revision: RevisionHead } | { started: false; running: RevisionHead };

export interface StartInput {
  startedBy: string;
  bucket: string;
  startedAt: Date;
  /** Running rows started before this are failed (`PUBLISH_TIMED_OUT`) and do not block. */
  staleBefore: Date;
  /** A rollback records the revision it puts back (spec 036); a publish leaves it out. */
  rollbackOf?: number | null;
}

export interface FinishOutcome {
  finishedAt: Date;
  files: RevisionFile[];
  summary: RevisionSummary;
  warnings: RevisionWarning[];
  /** #121: the manifest each language file was made from; null when not known (a rollback to an older revision). */
  manifests: RevisionManifestRef[] | null;
  /** #58: what each language file was made from; null when not known (a rollback to an older revision). */
  provenance: RevisionProvenance[] | null;
}

export interface FailOutcome {
  finishedAt: Date;
  error: RevisionError;
  files: RevisionFile[] | null;
  summary: RevisionSummary | null;
}

/** The error a running row older than the stale limit gets when the next publish starts. */
export const TIMED_OUT_ERROR: RevisionError = { code: 'PUBLISH_TIMED_OUT', message: 'Did not finish within 10 minutes' };

export interface RevisionsRepository {
  /** Atomic: fail stale running rows, refuse while one is running, else insert number = highest + 1 as running. */
  start: (input: StartInput) => Promise<StartResult>;
  /** True while revision `number` is `running` (the write fence, FR-017). */
  holds: (number: number) => Promise<boolean>;
  /** Marks a running revision `published`, inside the caller's unit; undefined when it is no longer running (never overwrites it). */
  finish: (number: number, outcome: FinishOutcome, unit: UnitHandle) => Promise<RevisionHead | undefined>;
  /** Marks a running revision `failed`; undefined when it is no longer running (never overwrites it). */
  fail: (number: number, outcome: FailOutcome) => Promise<RevisionHead | undefined>;
  /** The published revision with the highest number. */
  findLive: () => Promise<RevisionHead | undefined>;
  /** The running revision started at or after `staleBefore`. */
  findRunning: (staleBefore: Date) => Promise<RevisionHead | undefined>;
  /** The `limit` revisions with the highest numbers, whatever their state, with their files; highest first (spec 035). */
  findRecent: (limit: number) => Promise<RevisionRecord[]>;
  /** `limit` revisions after skipping `offset`, highest number first, without files; and the total (spec 036). */
  findPage: (page: { limit: number; offset: number }) => Promise<RevisionPage>;
  /** A revision with its files. */
  findByNumber: (number: number) => Promise<RevisionRecord | undefined>;
  /**
   * The published revision with the highest number whose language files list this pack version (a content item id);
   * with `number`, that revision when it is published and lists it (Git Issue #58).
   */
  findShipping: (itemId: string, number?: number) => Promise<RevisionRecord | undefined>;
}

/** The head of a record (drops `files` and `provenance`). */
export const headOf = ({ files: _files, provenance: _provenance, ...head }: RevisionRecord): RevisionHead => head;
