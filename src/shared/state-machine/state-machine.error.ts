import { AppError, CodedConflictError } from '@/shared/http/errors';

/** 409 `INVALID_TRANSITION`: the move is not in the machine's table. `details.allowed` lists what `from` may move to. */
export class InvalidTransitionError extends CodedConflictError {
  constructor(subject: string, from: string, to: string, allowed: readonly string[]) {
    super('INVALID_TRANSITION', `Cannot change ${subject} from ${from} to ${to}`, { from, to, allowed: [...allowed] });
  }
}

/**
 * 500 `CORRUPT_STATE`: a stored state is not a state of the machine (a bad row, or a value written by a newer release).
 * The client gets a generic message and never the stored value; `logFields` carries the subject and the value to the
 * error log (the error handler logs every 5xx `AppError` with them).
 */
export class CorruptStateError extends AppError {
  override readonly logFields: Readonly<Record<string, string>>;

  constructor(subject: string, stored: string) {
    super(500, 'CORRUPT_STATE', 'The stored state of this record is not valid');
    this.logFields = { subject, stored };
  }
}
