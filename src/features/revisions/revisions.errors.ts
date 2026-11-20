import { AppError, CodedConflictError } from '@/shared/http/errors';

/** 503: the content bucket could not be read during the existence check; nothing was written. */
export class StorageUnavailableError extends AppError {
  constructor(revision: number) {
    super(503, 'STORAGE_UNAVAILABLE', 'The content bucket could not be reached, so nothing was published. Publish again in a minute.', {
      revision,
    });
  }
}

const languages = (n: number): string => `${String(n)} language(s)`;

/** 503: a write failed part-way; the language files already written are live (spec 032 FR-011, Q1 A). */
export class PublishWriteFailedError extends AppError {
  constructor(revision: number, failedPath: string, written: readonly string[]) {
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
