import type { Request, RequestHandler, Response } from 'express';
import { findCurrentUser } from '@/shared/auth/auth';
import { contractOperation, NOT_RECORDED } from './audit-log.coverage';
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
}

/** The last path segment of a created record's `Location`, if any. */
const createdId = (res: Response): string[] => {
  const location = res.getHeader('Location');
  if (typeof location !== 'string') return [];
  const last = location.split('?')[0]?.split('/').filter((part) => part !== '').pop();
  return last === undefined ? [] : [decodeURIComponent(last)];
};

/** The change a finished request made, or undefined when it is not one to record. */
function changeOf(req: Request, res: Response, mountPath: string, now: () => Date): AuditChangeInput | undefined {
  if (res.statusCode < 200 || res.statusCode > 299) return undefined;
  const route: unknown = req.route;
  const routePath = typeof route === 'object' && route !== null ? (route as { path?: unknown }).path : undefined;
  if (typeof routePath !== 'string') return undefined;
  const operation = contractOperation(req.method, mountPath, routePath);
  if (operation in NOT_RECORDED) return undefined;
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
    records: [...new Set([...params, ...createdId(res)])],
    status: res.statusCode,
  };
}

/**
 * Git Issue #118: put in front of each signed-in and session-only mount's router, after its guards. A POST, PUT,
 * PATCH or DELETE answered 2xx, except the operations `NOT_RECORDED` lists, adds one `change` entry (one per request,
 * however many mounts share its path) before the answer
 * is sent: the response's end waits for the recorder, which never throws (three tries, then the error log). Nothing
 * of the request body is kept.
 */
export function recordChanges({ changes, mountPath, now = () => new Date() }: RecordChangesDeps): RequestHandler {
  return (req, res, next) => {
    // A path mounted more than once (`/api/languages`) passes each of its mounts: only the first wraps the answer.
    if (!WRITE_METHODS.has(req.method) || res.locals[WRAPPED] === true) {
      next();
      return;
    }
    res.locals[WRAPPED] = true;
    const end = res.end.bind(res) as (...args: unknown[]) => Response;
    res.end = ((...args: unknown[]): Response => {
      const change = changeOf(req, res, mountPath, now);
      if (change === undefined) return end(...args);
      void changes.recordChange(change).then(() => end(...args));
      return res;
    }) as Response['end'];
    next();
  };
}
