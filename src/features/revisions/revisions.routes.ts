import { Router, type Request } from 'express';
import { currentUser, EDITOR_ROLES, requireRole, requireSession } from '@/shared/auth/auth';
import { UnsupportedMediaTypeError } from '@/shared/http/errors';
import type { RevisionsService } from './revisions.service';
import { publishRequestSchema } from './revisions.validation';

/** True when the request carries a body: a `Transfer-Encoding`, or a `Content-Length` other than 0. */
const hasBody = (req: Request): boolean =>
  req.headers['transfer-encoding'] !== undefined || (req.headers['content-length'] ?? '0') !== '0';

/** Mounted at /api/revisions (signed-in). */
export function createRevisionsRouter(service: RevisionsService): Router {
  const router = Router();
  // Publishing to app users is a human decision: bearer (MCP) tokens get 403 here, before the role check (spec 032 AC14,
  // AC16; the spec 024 rule).
  const sessionOnly = requireSession();
  const editorOnly = requireRole(EDITOR_ROLES);

  router.post('/', sessionOnly, editorOnly, async (req, res) => {
    // The JSON parser leaves any other body unread, so it would look empty: refuse it (FR-015, AC12).
    if (hasBody(req) && req.is('application/json') !== 'application/json') {
      throw new UnsupportedMediaTypeError('Send no body, or an empty JSON object ({}) as application/json');
    }
    publishRequestSchema.parse(req.body ?? {});
    const revision = await service.publish(currentUser(req).email);
    // The created revision is the live one; there is no per-number route yet (CLT-220).
    res.status(201).location(`${req.baseUrl}/live`).json(revision);
  });

  router.get('/live', async (_req, res) => {
    res.json(await service.status());
  });

  return router;
}
