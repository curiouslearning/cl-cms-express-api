import type { Request, RequestHandler, Response } from 'express';
import { findCurrentUser } from '@/shared/auth/auth';
import { accessChange, nothingWasStored, storedRecords } from '@/shared/http/stored';
import { BY_EMAIL, contractOperation, NOT_RECORDED, RECORDED_WHEN_STORED } from './audit-log.coverage';
import type { AuditChangeInput, AuditChangeRecorder } from './audit-log.service';

const WRITE_METHODS: ReadonlySet<string> = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
/** A path longer than this is cut: the entry names the change, it does not keep the request. */
const MAX_PATH = 2048;
/** Set on `res.locals` by the first `recordChanges` a request passes (Git Issue #118 review: one entry per request). */
const WRAPPED = 'auditChangeWrapped';

export interface RecordChangesDeps {
  changes: AuditChangeRecorder;
  /** The mount's path as `buildCms` declares it (`/api/words`), so the operation is the contract's, whatever the case. */
  mountPath: string;
  /** Defaults to the real clock. */
  now?: () => Date;
  /** A person's user id by email, removed people included, for the `BY_EMAIL` operations; without it they keep no record. */
  userIdOf?: (email: string) => Promise<string | undefined>;
}

/** The last path segment of a created record's `Location`, if any; none when it cannot be decoded. */
const createdId = (res: Response): string[] => {
  const location = res.getHeader('Location');
  if (typeof location !== 'string') return [];
  const last = location.split('?')[0]?.split('/').filter((part) => part !== '').pop();
  if (last === undefined) return [];
  try {
    return [decodeURIComponent(last)];
  } catch {
    return [];
  }
};

/** The change a finished request made, or undefined when it is not one to record. */
function changeOf(req: Request, res: Response, mountPath: string, now: () => Date): AuditChangeInput | undefined {
  if (res.statusCode < 200 || res.statusCode > 299) return undefined;
  const route: unknown = req.route;
  const routePath = typeof route === 'object' && route !== null ? (route as { path?: unknown }).path : undefined;
  if (typeof routePath !== 'string') return undefined;
  const operation = contractOperation(req.method, mountPath, routePath);
  if (operation in NOT_RECORDED) return undefined;
  if (operation in RECORDED_WHEN_STORED && nothingWasStored(res)) return undefined;
  const user = findCurrentUser(req);
  if (user === undefined) return undefined;
  // Express 5 gives a wildcard parameter as its segments.
  const params = Object.values(req.params as Record<string, string | string[]>).map((value) => (Array.isArray(value) ? value.join('/') : value));
  return {
    at: now(),
    actor: { userId: user.id, email: user.email },
    via: user.credential,
    operation,
    path: (req.originalUrl.split('?')[0] ?? '').slice(0, MAX_PATH),
    records: [...new Set([...params, ...createdId(res), ...storedRecords(res)])],
    status: res.statusCode,
    tokenId: user.tokenId ?? null,
    access: accessChange(res),
  };
}

/**
 * Git Issue #118: put in front of each signed-in and session-only mount's router, after its guards. A POST, PUT,
 * PATCH or DELETE answered 2xx, except the operations `NOT_RECORDED` lists, adds one `change` entry (one per request,
 * however many mounts share its path) before the answer
 * is sent: the response's end waits for the recorder, which never throws (three tries, then the error log). Nothing
 * of the request body is kept.
 */
/** A `BY_EMAIL` change as it is kept: the contract's path, and the people's user ids for their emails. */
async function withoutEmails(change: AuditChangeInput, userIdOf: RecordChangesDeps['userIdOf']): Promise<AuditChangeInput> {
  if (!BY_EMAIL.has(change.operation)) return change;
  let ids: (string | undefined)[] = [];
  try {
    ids = userIdOf === undefined ? [] : await Promise.all(change.records.map((email) => userIdOf(email.toLowerCase())));
  } catch {
    // A failed lookup keeps no record rather than the email.
  }
  return {
    ...change,
    path: change.operation.slice(change.operation.indexOf(' ') + 1),
    records: [...new Set(ids.filter((id): id is string => id !== undefined))],
  };
}

export function recordChanges({ changes, mountPath, now = () => new Date(), userIdOf }: RecordChangesDeps): RequestHandler {
  return (req, res, next) => {
    // A path mounted more than once (`/api/languages`) passes each of its mounts: only the first wraps the answer.
    if (!WRITE_METHODS.has(req.method) || res.locals[WRAPPED] === true) {
      next();
      return;
    }
    res.locals[WRAPPED] = true;
    const end = res.end.bind(res) as (...args: unknown[]) => Response;
    const setHeader = res.setHeader.bind(res);
    let held = false;
    res.end = ((...args: unknown[]): Response => {
      // A second answer while the first is held (a handler that answered, then threw) is dropped.
      if (held) return res;
      const change = changeOf(req, res, mountPath, now);
      if (change === undefined) return end(...args);
      held = true;
      // Nothing changes the held answer: its status and headers are sent as they were.
      const status = res.statusCode;
      res.setHeader = (() => res) as Response['setHeader'];
      void withoutEmails(change, userIdOf)
        .then((kept) => changes.recordChange(kept))
        .then(() => {
          res.setHeader = setHeader;
          res.statusCode = status;
          end(...args);
        });
      return res;
    }) as Response['end'];
    next();
  };
}
