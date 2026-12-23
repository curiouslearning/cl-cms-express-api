import { Router, type Request, type Response } from 'express';
import { ADMIN_ROLES, currentUser, EDITOR_ROLES, requireRole, requireSession } from '@/shared/auth/auth';
import { publicBaseOf } from '@/shared/http/public-base';
import { addStoredRecords, markNothingStored } from '@/shared/http/stored';
import type { SchemaProposalsService } from './apps.proposals.service';
import type { SchemaVersionsService } from './apps.schema-versions.service';
import type { AppsService } from './apps.service';
import {
  checkDefinitionSchema,
  contentDetailQuerySchema,
  contentListQuerySchema,
  contentParamsSchema,
  contentVersionParamsSchema,
  createAppSchema,
  createContentSchema,
  createLanguageVersionSchema,
  dismissProposalQuerySchema,
  idParamsSchema,
  importSchemaSchema,
  prepareContentVersionSchema,
  resolveContentSchema,
  publicContentParamsSchema,
  revisionParamsSchema,
  saveSchemaVersionSchema,
  updateAppSchema,
  updateContentSchema,
} from './apps.validation';

/** The schema version of a served public document (contract §6.6), listed in `Access-Control-Expose-Headers`. */
export const CONTENT_SCHEMA_VERSION_HEADER = 'X-Content-Schema-Version';

/** RFC 9745 `Deprecation` of the old schema paths (contract §8.2): 2026-10-22T00:00:00Z. */
export const SCHEMA_PATHS_DEPRECATED_AT = '@1792627200';

/** Marks a deprecated use (contract §8.2): `Deprecation` and the successor, the app's schema versions. */
function deprecated(res: Response, appPath: string): void {
  res.setHeader('Deprecation', SCHEMA_PATHS_DEPRECATED_AT);
  res.setHeader('Link', `<${appPath}/schema/versions>; rel="successor-version"`);
}

/** Mounted at /api/apps (signed-in; JSON bodies up to 5 MB, parsed after authentication). */
export function createAppsRouter(
  service: AppsService,
  versions: SchemaVersionsService,
  proposals: SchemaProposalsService,
  publicApiBase?: string,
): Router {
  const router = Router();
  const base = (req: Request): string => publicBaseOf(req, publicApiBase);
  const adminOnly = requireRole(ADMIN_ROLES);
  const editorOnly = requireRole(EDITOR_ROLES);
  // Git Issue #120: accepting or discarding a token's draft is a person's act, so a bearer token is refused first. So
  // is changing which schema version is active (Git Issue #83): activating one, or the deprecated reload.
  const sessionOnly = requireSession();

  router.get('/', async (_req, res) => {
    res.json(await service.listApps());
  });

  router.post('/', adminOnly, async (req, res) => {
    const input = createAppSchema.parse(req.body);
    const created = await service.createApp(input, currentUser(req).email);
    if (input.schema !== undefined) deprecated(res, `${req.baseUrl}/${created.id}`);
    res.status(201).location(`${req.baseUrl}/${created.id}`).json(created);
  });

  router.get('/:id', async (req, res) => {
    res.json(await service.getApp(idParamsSchema.parse(req.params).id));
  });

  router.patch('/:id', adminOnly, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const input = updateAppSchema.parse(req.body);
    const updated = await service.updateApp(id, input, currentUser(req).email);
    if (input.schema !== undefined) deprecated(res, `${req.baseUrl}/${id}`);
    res.json(updated);
  });

  router.post('/:id/schema/reload', sessionOnly, adminOnly, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const reloaded = await service.reloadSchema(id, currentUser(req).email);
    deprecated(res, `${req.baseUrl}/${id}`);
    res.json(reloaded);
  });

  router.delete('/:id', adminOnly, async (req, res) => {
    await service.deleteApp(idParamsSchema.parse(req.params).id);
    res.status(204).end();
  });

  // Schema versions (spec 017, contract §8.1) ----------------------------------------------------------------------

  router.get('/:id/schema', async (req, res) => {
    res.json(await versions.getActive(idParamsSchema.parse(req.params).id));
  });

  router.get('/:id/schema/versions', async (req, res) => {
    res.json(await versions.list(idParamsSchema.parse(req.params).id));
  });

  router.get('/:id/schema/versions/:revision', async (req, res) => {
    const { id, revision } = revisionParamsSchema.parse(req.params);
    res.json(await versions.get(id, revision));
  });

  router.post('/:id/schema/versions', adminOnly, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const user = currentUser(req);
    const saved = await versions.save(id, saveSchemaVersionSchema.parse(req.body), user.email, user.credential);
    if (!saved.created) {
      res.json(saved.version);
      return;
    }
    res.status(201).location(`${req.baseUrl}/${id}/schema/versions/${String(saved.version.revision)}`).json(saved.version);
  });

  router.post('/:id/schema/versions/:revision/activate', sessionOnly, adminOnly, async (req, res) => {
    const { id, revision } = revisionParamsSchema.parse(req.params);
    res.json(await versions.activate(id, revision, currentUser(req).email));
  });

  router.get('/:id/schema/versions/:revision/readiness', async (req, res) => {
    const { id, revision } = revisionParamsSchema.parse(req.params);
    res.json(await versions.readiness(id, revision));
  });

  router.get('/:id/schema/activations', async (req, res) => {
    res.json(await versions.activations(idParamsSchema.parse(req.params).id));
  });

  router.post('/:id/schema/check', adminOnly, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    res.json(await versions.check(id, checkDefinitionSchema.parse(req.body).definition));
  });

  router.post('/:id/schema/import', adminOnly, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    res.json(await versions.importSchema(id, importSchemaSchema.parse(req.body)));
  });

  // Git Issue #119: the schema an engine upload proposed; an admin saves it through the versions route, then dismisses it.
  router.get('/:id/schema/proposal', async (req, res) => {
    res.json(await proposals.get(idParamsSchema.parse(req.params).id));
  });

  router.delete('/:id/schema/proposal', adminOnly, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    await proposals.dismiss(id, dismissProposalQuerySchema.parse(req.query).contentItemId);
    res.status(204).end();
  });

  // Contents ------------------------------------------------------------------------------------------------------

  router.get('/:id/contents', async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const { lang, proposed } = contentListQuerySchema.parse(req.query);
    res.json(await service.listContents(id, lang, base(req), { proposed }));
  });

  router.post('/:id/contents', editorOnly, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const created = await service.createContent(id, createContentSchema.parse(req.body), currentUser(req), base(req));
    res.status(201).location(`${req.baseUrl}/${id}/contents/${created.id}`).json(created);
  });

  router.get('/:id/contents/:contentId', async (req, res) => {
    const { id, contentId } = contentParamsSchema.parse(req.params);
    const { schemaRevision, draft } = contentDetailQuerySchema.parse(req.query);
    res.json(await service.getContent(id, contentId, base(req), schemaRevision, { draft }));
  });

  // Git Issue #55: another language's version, filled from its library; stored as a draft only when nothing is missing.
  router.post('/:id/contents/:contentId/language-version', editorOnly, async (req, res) => {
    const { id, contentId } = contentParamsSchema.parse(req.params);
    const input = createLanguageVersionSchema.parse(req.body);
    const result = await service.createLanguageVersion(id, contentId, input, currentUser(req), base(req));
    if (result.content === null) {
      markNothingStored(res);
      res.json(result);
      return;
    }
    if (result.content.version !== null) addStoredRecords(res, [result.content.version.id]);
    // A proposed document is read only as its draft (Git Issue #120), so its address asks for the draft.
    const url = `${req.baseUrl}/${id}/contents/${result.content.id}`;
    res.status(201).location(result.content.proposed ? `${url}?draft=true&schemaRevision=${String(result.schemaRevision)}` : url).json(result);
  });

  router.get('/:id/contents/:contentId/versions', async (req, res) => {
    const { id, contentId } = contentParamsSchema.parse(req.params);
    res.json(await service.listContentVersions(id, contentId));
  });

  router.post('/:id/contents/:contentId/versions/prepare', editorOnly, async (req, res) => {
    const { id, contentId } = contentParamsSchema.parse(req.params);
    res.json(await service.prepareContentVersion(id, contentId, prepareContentVersionSchema.parse(req.body), base(req)));
  });

  router.post('/:id/contents/:contentId/resolve', editorOnly, async (req, res) => {
    const { id, contentId } = contentParamsSchema.parse(req.params);
    // An empty body (no JSON at all) is allowed.
    const input = resolveContentSchema.parse(req.body ?? {});
    res.json(await service.resolveContent(id, contentId, input, currentUser(req), base(req)));
  });

  router.get('/:id/contents/:contentId/versions/:versionId', async (req, res) => {
    const { id, contentId, versionId } = contentVersionParamsSchema.parse(req.params);
    res.json(await service.getContentVersion(id, contentId, versionId));
  });

  router.post('/:id/contents/:contentId/versions/:versionId/accept', sessionOnly, editorOnly, async (req, res) => {
    const { id, contentId, versionId } = contentVersionParamsSchema.parse(req.params);
    res.json(await service.acceptDraft(id, contentId, versionId, currentUser(req).email, base(req)));
  });

  router.post('/:id/contents/:contentId/versions/:versionId/discard', sessionOnly, editorOnly, async (req, res) => {
    const { id, contentId, versionId } = contentVersionParamsSchema.parse(req.params);
    res.json(await service.discardDraft(id, contentId, versionId, currentUser(req).email));
  });

  router.patch('/:id/contents/:contentId', editorOnly, async (req, res) => {
    const { id, contentId } = contentParamsSchema.parse(req.params);
    const input = updateContentSchema.parse(req.body);
    res.json(await service.updateContent(id, contentId, input, currentUser(req), base(req)));
  });

  router.delete('/:id/contents/:contentId', editorOnly, async (req, res) => {
    const { id, contentId } = contentParamsSchema.parse(req.params);
    await service.deleteContent(id, contentId, currentUser(req));
    res.status(204).end();
  });

  return router;
}

/**
 * Mounted at /api/public/contents: no credential, readable from any origin (CORS is set by the mount), never cached.
 * Anyone holding a content id can read it (accepted MVP risk; ids are random UUIDs).
 */
export function createPublicContentsRouter(service: AppsService): Router {
  const router = Router();

  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  router.get('/:contentId', async (req, res) => {
    const { document, schemaVersion } = await service.publicDocument(publicContentParamsSchema.parse(req.params).contentId);
    // The served content version's schema version (contract §6.6); exposed to the game by CORS.
    if (schemaVersion !== null) res.setHeader(CONTENT_SCHEMA_VERSION_HEADER, schemaVersion);
    res.json(document);
  });

  return router;
}
