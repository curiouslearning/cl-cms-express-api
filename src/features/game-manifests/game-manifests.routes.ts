import { Router, type RequestHandler } from 'express';
import { languageCodeParamsSchema } from '@/features/languages';
import { currentUser, EDITOR_ROLES, requireRole, requireSession } from '@/shared/auth/auth';
import type { GameManifestsService } from './game-manifests.service';
import {
  addGameManifestEntrySchema,
  changeGameManifestEntrySchema,
  createGameManifestSchema,
  expectedVersionQuerySchema,
  gameManifestEntryParamsSchema,
  gameManifestParamsSchema,
  gameManifestPinParamsSchema,
  orderGameManifestSchema,
  pinGameManifestEntrySchema,
  listGameManifestsQuerySchema,
  readGameManifestQuerySchema,
  stateChangeSchema,
  updateGameManifestSchema,
} from './game-manifests.validation';

/**
 * Mounted at /api/game-manifests (signed-in, #121). Anyone signed in reads; editors change (edit tokens too, as on the
 * other editor routes: nothing reaches phones before a signed-in Publish); editors with a session promote and move
 * back (#122).
 */
export function createGameManifestsRouter(service: GameManifestsService): Router {
  const router = Router();
  const editorOnly = requireRole(EDITOR_ROLES);
  // #122: moving a manifest on is a person's act (#83): bearer tokens get 403 here, before the role check.
  const sessionOnly = requireSession();
  // #172: a bearer token that is about to be refused leaves one audit entry, as on Publish (revisions.routes.ts); the
  // session guard answers without waiting for it.
  const logTokenRefusal =
    (action: 'promote' | 'move-back'): RequestHandler =>
    (req, _res, next) => {
      const user = currentUser(req);
      const target = gameManifestParamsSchema.safeParse(req.params);
      if (user.credential !== 'session' && target.success) {
        // It never throws; the catch keeps a rejection (a logger that throws) from ever becoming an unhandled one.
        void service.tokenRefused(action, target.data.id, { userId: user.id, email: user.email }).catch(() => undefined);
      }
      next();
    };

  router.get('/', async (req, res) => {
    const { language, purpose, state } = listGameManifestsQuerySchema.parse(req.query);
    res.json({
      items: await service.list({
        ...(language === undefined ? {} : { langCode: language }),
        ...(purpose === undefined ? {} : { purpose }),
        ...(state === undefined ? {} : { state }),
      }),
    });
  });

  router.get('/language/:code', async (req, res) => {
    const { code } = languageCodeParamsSchema.parse(req.params);
    const { include } = readGameManifestQuerySchema.parse(req.query);
    res.json(await service.getLanguage(code, { checks: include === 'checks' }));
  });

  router.get('/:id', async (req, res) => {
    const { id } = gameManifestParamsSchema.parse(req.params);
    const { include } = readGameManifestQuerySchema.parse(req.query);
    res.json(await service.get(id, { checks: include === 'checks' }));
  });

  router.post('/', editorOnly, async (req, res) => {
    const input = createGameManifestSchema.parse(req.body);
    const created = await service.create(input, currentUser(req).email);
    res.status(201).location(`/api/game-manifests/${created.id}`).json(created);
  });

  router.patch('/:id', editorOnly, async (req, res) => {
    const { id } = gameManifestParamsSchema.parse(req.params);
    const input = updateGameManifestSchema.parse(req.body);
    res.json(await service.update(id, input, currentUser(req).email));
  });

  router.delete('/:id', editorOnly, async (req, res) => {
    const { id } = gameManifestParamsSchema.parse(req.params);
    const { expectedVersion } = expectedVersionQuerySchema.parse(req.query);
    await service.remove(id, expectedVersion);
    res.status(204).end();
  });

  router.post('/:id/entries', editorOnly, async (req, res) => {
    const { id } = gameManifestParamsSchema.parse(req.params);
    const { appKey, expectedVersion } = addGameManifestEntrySchema.parse(req.body);
    const manifest = await service.addEntry(id, appKey, expectedVersion, currentUser(req).email);
    res.status(201).location(`/api/game-manifests/${id}/entries/${appKey}`).json(manifest);
  });

  router.patch('/:id/entries/:appKey', editorOnly, async (req, res) => {
    const { id, appKey } = gameManifestEntryParamsSchema.parse(req.params);
    const { expectedVersion, ...change } = changeGameManifestEntrySchema.parse(req.body);
    res.json(await service.changeEntry(id, appKey, change, expectedVersion, currentUser(req).email));
  });

  router.put('/:id/entries/:appKey/pins/:kind', editorOnly, async (req, res) => {
    const { id, appKey, kind } = gameManifestPinParamsSchema.parse(req.params);
    const { itemId, expectedVersion } = pinGameManifestEntrySchema.parse(req.body);
    res.json(await service.pin(id, appKey, kind, itemId, expectedVersion, currentUser(req).email));
  });

  // 200 with the manifest, not 204: the editor needs the new version (contracts/rest-api.md).
  router.delete('/:id/entries/:appKey', editorOnly, async (req, res) => {
    const { id, appKey } = gameManifestEntryParamsSchema.parse(req.params);
    const { expectedVersion } = expectedVersionQuerySchema.parse(req.query);
    res.json(await service.removeEntry(id, appKey, expectedVersion, currentUser(req).email));
  });

  router.put('/:id/order', editorOnly, async (req, res) => {
    const { id } = gameManifestParamsSchema.parse(req.params);
    const { appKeys, expectedVersion } = orderGameManifestSchema.parse(req.body);
    res.json(await service.order(id, appKeys, expectedVersion, currentUser(req).email));
  });

  // #122: Development to QA, and back. Production is reached only through Publish (/api/revisions).
  router.post('/:id/promotion', logTokenRefusal('promote'), sessionOnly, editorOnly, async (req, res) => {
    const { id } = gameManifestParamsSchema.parse(req.params);
    const { expectedVersion } = stateChangeSchema.parse(req.body ?? {});
    const user = currentUser(req);
    res.json(await service.promote(id, expectedVersion, { userId: user.id, email: user.email }));
  });

  router.post('/:id/demotion', logTokenRefusal('move-back'), sessionOnly, editorOnly, async (req, res) => {
    const { id } = gameManifestParamsSchema.parse(req.params);
    const { expectedVersion } = stateChangeSchema.parse(req.body ?? {});
    const user = currentUser(req);
    res.json(await service.demote(id, expectedVersion, { userId: user.id, email: user.email }));
  });

  return router;
}
