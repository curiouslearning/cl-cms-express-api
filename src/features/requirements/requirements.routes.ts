import { Router, type Request } from 'express';
import { z } from 'zod';
import { ADMIN_ROLES, currentUser, requireRole } from '@/shared/auth/auth';
import type { RequirementsService } from './requirements.service';
import type { Scope } from './requirements.types';
import { dryRunBodySchema, parseRequirementsFile, saveBodySchema, toRules } from './requirements.validation';

const slug = z.string().trim().min(1).max(64);
const scopeParamsSchema = z.object({ slug, core: slug.optional() });
const revisionParamsSchema = z.object({ revision: z.coerce.number().int().min(1) });
const checkQuerySchema = z.object({ language: z.string().trim().min(1, 'Language is required').max(64) });

const scopeOf = (req: Request): Scope => {
  const { slug: engineSlug, core } = scopeParamsSchema.parse(req.params);
  return { engineSlug, coreSlug: core ?? null };
};

const revisionOf = (req: Request): number => revisionParamsSchema.parse(req.params).revision;

/**
 * Mounted at /api/requirements (POC, CLT-129). The same routes serve an engine's own list (`/:slug`) and a book's
 * additions and replacements on top of it (`/:slug/cores/:core`, D2). Reading and checking are for any signed-in
 * user; saving, activating, dry runs and imports are for admins (D3, D6).
 */
export function createRequirementsRouter(service: RequirementsService): Router {
  const router = Router();
  const adminOnly = requireRole(ADMIN_ROLES);

  for (const base of ['/:slug', '/:slug/cores/:core']) {
    router.get(base, async (req, res) => {
      res.json(await service.get(scopeOf(req)));
    });

    router.post(base, adminOnly, async (req, res) => {
      const { note, rules, baseRevision } = saveBodySchema.parse(req.body);
      const input = { note, rules: toRules(rules), ...(baseRevision === undefined ? {} : { baseRevision }) };
      res.status(201).json(await service.save(scopeOf(req), input, currentUser(req).email));
    });

    router.get(`${base}/versions`, async (req, res) => {
      res.json({ versions: await service.versions(scopeOf(req)) });
    });

    router.get(`${base}/versions/:revision`, async (req, res) => {
      res.json(await service.version(scopeOf(req), revisionOf(req)));
    });

    router.post(`${base}/versions/:revision/activate`, adminOnly, async (req, res) => {
      res.json(await service.activate(scopeOf(req), revisionOf(req), currentUser(req).email));
    });

    router.get(`${base}/log`, async (req, res) => {
      res.json({ entries: await service.log(scopeOf(req)) });
    });

    router.get(`${base}/check`, async (req, res) => {
      const { language } = checkQuerySchema.parse(req.query);
      res.json(await service.check(scopeOf(req), language));
    });

    router.post(`${base}/dry-run`, adminOnly, async (req, res) => {
      const { language, rules } = dryRunBodySchema.parse(req.body);
      res.json(await service.dryRun(scopeOf(req), language, toRules(rules)));
    });

    router.post(`${base}/import`, adminOnly, async (req, res) => {
      const scope = scopeOf(req);
      const file = parseRequirementsFile(req.body);
      const { version, created } = await service.importFile(scope, file, currentUser(req).email);
      res.status(created ? 201 : 200).json({ ...version, created });
    });
  }

  return router;
}
