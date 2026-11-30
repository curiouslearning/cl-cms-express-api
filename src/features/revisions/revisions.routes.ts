import { Router, type Request } from 'express';
import { ADMIN_ROLES, currentUser, EDITOR_ROLES, hasRole, requireRole, requireSession } from '@/shared/auth/auth';
import { ForbiddenError, UnsupportedMediaTypeError } from '@/shared/http/errors';
import type { RevisionsService } from './revisions.service';
import { publishRequestSchema, revisionDetailQuerySchema, revisionListQuerySchema, revisionNumberParamsSchema } from './revisions.validation';

/** True when the request carries a body: a `Transfer-Encoding`, or a `Content-Length` other than 0. */
const hasBody = (req: Request): boolean =>
  req.headers['transfer-encoding'] !== undefined || (req.headers['content-length'] ?? '0') !== '0';

/** Mounted at /api/revisions (signed-in). `/live` and `/preview` are declared before `/:number`. */
export function createRevisionsRouter(service: RevisionsService): Router {
  const router = Router();
  // Publishing and rolling back are human decisions: bearer (MCP) tokens get 403 here, before the role check (spec 032
  // AC14, AC16; spec 036 AC13; the spec 024 rule).
  const sessionOnly = requireSession();
  const editorOnly = requireRole(EDITOR_ROLES);

  router.post('/', sessionOnly, editorOnly, async (req, res) => {
    // The JSON parser leaves any other body unread, so it would look empty: refuse it (FR-015, AC12).
    if (hasBody(req) && req.is('application/json') !== 'application/json') {
      throw new UnsupportedMediaTypeError('Send no body, or an empty JSON object ({}) as application/json');
    }
    publishRequestSchema.parse(req.body ?? {});
    const revision = await service.publish(currentUser(req).email);
    res.status(201).location(`${req.baseUrl}/${String(revision.number)}`).json(revision);
  });

  // Rollback (spec 036): the same guards in the same order as publish (session, then role), then the number.
  router.post('/:number/rollback', sessionOnly, editorOnly, async (req, res) => {
    if (hasBody(req) && req.is('application/json') !== 'application/json') {
      throw new UnsupportedMediaTypeError('Send no body, or an empty JSON object ({}) as application/json');
    }
    publishRequestSchema.parse(req.body ?? {});
    const { number } = revisionNumberParamsSchema.parse(req.params);
    const revision = await service.rollback(number, currentUser(req).email);
    res.status(201).location(`${req.baseUrl}/${String(revision.number)}`).json(revision);
  });

  router.get('/', async (req, res) => {
    res.json(await service.list(revisionListQuerySchema.parse(req.query)));
  });

  router.get('/live', async (_req, res) => {
    res.json(await service.status());
  });

  // Read-only for anyone signed in: generates the files as a publish would, writes and records nothing (spec 036).
  router.get('/preview', async (_req, res) => {
    res.json(await service.preview());
  });

  // Read-only for anyone signed in; the stored JSON is for admins only (spec 036 I1: the CMS has no developer role).
  router.get('/:number', async (req, res) => {
    const { number } = revisionNumberParamsSchema.parse(req.params);
    const { include } = revisionDetailQuerySchema.parse(req.query);
    if (include === 'json' && !hasRole(currentUser(req), ADMIN_ROLES)) {
      throw new ForbiddenError("Only an admin can read a revision's stored JSON");
    }
    res.json(await service.get(number, include === 'json'));
  });

  return router;
}
