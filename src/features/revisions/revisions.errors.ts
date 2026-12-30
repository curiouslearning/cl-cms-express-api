import { AppError, CodedConflictError } from '@/shared/http/errors';
import type { RevisionState } from './revisions.types';

/**
 * The storage error behind a 503, for the revision's record only (`error.details.cause`): the answer never carries it
 * (no internal detail in responses, constitution IV).
 */
export interface StorageCause {
  readonly storageError: string;
}

export const hasStorageCause = (error: unknown): error is StorageCause =>
  typeof error === 'object' && error !== null && typeof (error as { storageError?: unknown }).storageError === 'string';

/** The existence check could not read `key` from the content bucket. */
export class ContentCheckError extends Error implements StorageCause {
  constructor(
    readonly key: string,
    readonly storageError: string,
  ) {
    super(`Could not check ${key} in the content bucket: ${storageError}`);
    this.name = 'ContentCheckError';
  }
}

/** 503: the content bucket could not be read during the existence check; nothing was written. */
export class StorageUnavailableError extends AppError implements StorageCause {
  constructor(
    revision: number,
    readonly storageError: string,
  ) {
    super(503, 'STORAGE_UNAVAILABLE', 'The content bucket could not be reached, so nothing was published. Publish again in a minute.', {
      revision,
    });
  }
}

const languages = (n: number): string => `${String(n)} language(s)`;

/** 503: a write failed part-way; the language files already written are live (spec 032 FR-011, Q1 A). */
export class PublishWriteFailedError extends AppError implements StorageCause {
  constructor(
    revision: number,
    failedPath: string,
    written: readonly string[],
    readonly storageError: string,
  ) {
    super(
      503,
      'PUBLISH_WRITE_FAILED',
      written.length > 0
        ? `Publish stopped part-way: ${languages(written.length)} were already updated for app users. Publish again to finish.`
        : 'Publish failed before anything was written. Publish again.',
      { revision, failedPath, written: [...written], liveChanged: written.length > 0 },
    );
  }
}

/** 503: the server started shutting down; the publish started no new write (spec 032 FR-017). */
export class PublishInterruptedError extends AppError {
  constructor(revision: number, written: readonly string[]) {
    super(503, 'PUBLISH_INTERRUPTED', 'The server is restarting. Publish again in a minute.', {
      revision,
      written: [...written],
      liveChanged: written.length > 0,
    });
  }
}

/**
 * 409: the 10-minute rule failed this revision while the request was still working (spec 032 FR-017). The takeover
 * already recorded the revision, so this error is never recorded again.
 */
export class PublishTakenOverError extends CodedConflictError {
  constructor(revision: number, written: readonly string[], indexWritten: boolean) {
    super(
      'PUBLISH_TAKEN_OVER',
      indexWritten
        ? `This publish was taken over after its files were written: index.json and ${String(written.length)} language file(s) are live, but the revision is recorded as failed. Publish again to record a revision.`
        : written.length > 0
          ? `This publish took longer than 10 minutes and another one took over; ${String(written.length)} language file(s) were already written and are live. Publish again.`
          : 'This publish took longer than 10 minutes and another one took over; nothing was written.',
      { revision, written: [...written], indexWritten },
    );
  }
}

/**
 * 503: every file was written, index.json last, but the revision could not be recorded as published (Git Issue #71).
 * The revision is recorded as failed with this error when that write works; otherwise it stays running until the
 * 10-minute rule fails it. A rollback (`rollbackOf`, the revision rolled back to) is told to roll back again: publishing
 * would put the CMS content back over the rolled-back files.
 */
export class PublishNotRecordedError extends AppError {
  constructor(revision: number, written: readonly string[], rollbackOf: number | null) {
    super(
      503,
      'PUBLISH_NOT_RECORDED',
      rollbackOf === null
        ? 'The files were published, but the revision could not be recorded. Publish again to record it.'
        : `The files of revision ${String(rollbackOf)} were put back, but the rollback could not be recorded. Roll back to revision ${String(rollbackOf)} again to record it.`,
      {
        revision,
        written: [...written],
        indexWritten: true,
        liveChanged: true,
      },
    );
  }
}

/** 409: a rollback's target is the live revision and nothing was attempted after it (spec 036 AC9, #182); no revision is created. */
export class RollbackTargetLiveError extends CodedConflictError {
  constructor(number: number) {
    super('ROLLBACK_TARGET_LIVE', `Revision ${String(number)} is already live, so there is nothing to roll back to.`, { number });
  }
}

/** 409: a rollback's target failed or is still running, so it has no published files (spec 036 AC9, I9). */
export class RollbackTargetNotPublishedError extends CodedConflictError {
  constructor(number: number, state: RevisionState) {
    super(
      'ROLLBACK_TARGET_NOT_PUBLISHED',
      state === 'failed'
        ? `Revision ${String(number)} failed, so it has no published files to put back. Choose a published revision.`
        : `Revision ${String(number)} is still running. Choose a published revision.`,
      { number, state },
    );
  }
}
