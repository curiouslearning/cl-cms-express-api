import { CodedConflictError } from '@/shared/http/errors';

/** 409 `INVALID_TRANSITION`: the move is not in the machine's table. `details.allowed` lists what `from` may move to. */
export class InvalidTransitionError extends CodedConflictError {
  constructor(subject: string, from: string, to: string, allowed: readonly string[]) {
    super('INVALID_TRANSITION', `Cannot change ${subject} from ${from} to ${to}`, { from, to, allowed: [...allowed] });
  }
}
