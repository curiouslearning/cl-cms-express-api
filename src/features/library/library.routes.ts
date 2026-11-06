import { Router } from 'express';
import { currentUser, EDITOR_ROLES, hasRole, requireRole } from '@/shared/auth/auth';
import type { LibraryReadService } from './library.read.service';
import type { SnapshotsService } from './library.snapshots.service';
import { createSnapshotSchema, idParamsSchema, listQuerySchema, snapshotListQuerySchema, summaryQuerySchema } from './library.validation';

/** Mounted at /api/library: the unified read API (spec 019). Reads need a signed-in user, nothing more. */
export function createLibraryRouter(read: LibraryReadService, snapshots: SnapshotsService): Router {
  const router = Router();
  const editorOnly = requireRole(EDITOR_ROLES);

  router.get('/summary', async (req, res) => {
    res.json(await read.summary(summaryQuerySchema.parse(req.query).language));
  });

  router.get('/assets', async (req, res) => {
    res.json(await read.list(listQuerySchema.parse(req.query)));
  });

  router.get('/assets/:id/usages', async (req, res) => {
    res.json(await read.usages(idParamsSchema.parse(req.params).id));
  });

  router.get('/assets/:id', async (req, res) => {
    res.json(await read.detail(idParamsSchema.parse(req.params).id));
  });

  // Snapshots (spec 019 section 3): `/snapshots/latest` is declared before `/snapshots/:id`. Ids are not UUIDs, so a
  // malformed one is simply a 404.
  router.post('/snapshots', editorOnly, async (req, res) => {
    const { languageCode } = createSnapshotSchema.parse(req.body);
    const { snapshot, created } = await snapshots.create(languageCode, currentUser(req).email);
    if (created) res.status(201).location(`${req.baseUrl}/snapshots/${snapshot.id}`);
    res.json({ ...snapshot, unchanged: !created });
  });

  router.get('/snapshots/latest', async (req, res) => {
    res.json(await snapshots.latest(summaryQuerySchema.parse(req.query).language, hasRole(currentUser(req), EDITOR_ROLES)));
  });

  router.get('/snapshots/:id', async (req, res) => {
    res.json(await snapshots.get(req.params.id, hasRole(currentUser(req), EDITOR_ROLES)));
  });

  router.get('/snapshots', async (req, res) => {
    const { language, limit, offset } = snapshotListQuerySchema.parse(req.query);
    res.json(await snapshots.list(language, limit, offset, hasRole(currentUser(req), EDITOR_ROLES)));
  });

  return router;
}
