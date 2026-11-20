import { AppError } from '@/shared/http/errors';

/** 503: the content bucket could not be read during the existence check; nothing was written. */
export class StorageUnavailableError extends AppError {
  constructor(revision: number) {
    super(503, 'STORAGE_UNAVAILABLE', 'The content bucket could not be reached, so nothing was published. Publish again in a minute.', {
      revision,
    });
  }
}
