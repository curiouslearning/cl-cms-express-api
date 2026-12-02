import { Router } from 'express';
import { currentUser, EDITOR_ROLES, requireRole } from '@/shared/auth/auth';
import type { EnginesService } from './engines.service';
import {
  coreSlugParamsSchema,
  coreSlugQuerySchema,
  engineSlugParamsSchema,
  reserveCoreSlugRequestSchema,
  reserveEngineSlugSchema,
  updateEngineSchema,
} from './engines.validation';

/** Mounted at /api/engines. */
export function createEnginesRouter(service: EnginesService): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    res.json(await service.list());
  });

  router.get('/:slug', async (req, res) => {
    const { slug } = engineSlugParamsSchema.parse(req.params);
    res.json(await service.get(slug));
  });

  router.patch('/:slug', requireRole(EDITOR_ROLES), async (req, res) => {
    const { slug } = engineSlugParamsSchema.parse(req.params);
    const input = updateEngineSchema.parse(req.body);
    res.json(await service.update(slug, input));
  });

  // Spec 040: the engine's gameplay data schema (the active version of its linked schema app), for every role.
  router.get('/:slug/schema', async (req, res) => {
    const { slug } = engineSlugParamsSchema.parse(req.params);
    res.json(await service.schemaOf(slug));
  });

  router.get('/:slug/cores', async (req, res) => {
    const { slug } = engineSlugParamsSchema.parse(req.params);
    res.json(await service.listCores(slug));
  });

  return router;
}

/**
 * Mounted at /api/engine-slugs. Immutable identities: no update or delete. Every signed-in role
 * may reserve slugs because all roles can upload.
 */
export function createEngineSlugsRouter(service: EnginesService): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    res.json(await service.listEngineSlugs());
  });

  router.post('/', async (req, res) => {
    const input = reserveEngineSlugSchema.parse(req.body);
    const created = await service.reserveEngineSlug(input, currentUser(req).email);
    res.status(201).location(`${req.baseUrl}/${created.slug}`).json(created);
  });

  router.get('/:slug', async (req, res) => {
    const { slug } = engineSlugParamsSchema.parse(req.params);
    res.json(await service.getEngineSlug(slug));
  });

  return router;
}

/** Mounted at /api/core-slugs: permanent core (book) slugs of initialized, core-level engines. */
export function createCoreSlugsRouter(service: EnginesService): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const { engineSlug } = coreSlugQuerySchema.parse(req.query);
    res.json(await service.listCoreSlugs(engineSlug));
  });

  router.post('/', async (req, res) => {
    const { engineSlug, ...input } = reserveCoreSlugRequestSchema.parse(req.body);
    const created = await service.reserveCoreSlug(engineSlug, input, currentUser(req).email);
    res.status(201).location(`${req.baseUrl}/${engineSlug}/${created.slug}`).json(created);
  });

  router.get('/:engineSlug/:slug', async (req, res) => {
    const { engineSlug, slug } = coreSlugParamsSchema.parse(req.params);
    res.json(await service.getCoreSlug(engineSlug, slug));
  });

  return router;
}
