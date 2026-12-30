import { Router, type RequestHandler } from 'express';
import { currentUser, EDITOR_ROLES, requireRole, requireSession } from '@/shared/auth/auth';
import { ConflictError, ForbiddenError } from '@/shared/http/errors';
import { parseMultipart } from '@/shared/http/multipart';
import type { ContentItemProvenanceService } from './content-items.provenance';
import type { ContentItemsService } from './content-items.service';
import type { Channel } from './content-items.types';
import type { UploadService } from './content-items.uploads';
import {
  contentItemFilterSchema,
  contentItemIdParamsSchema,
  deleteVersionQuerySchema,
  demotionQuerySchema,
  provenanceQuerySchema,
  updateContentItemSchema,
  createPreviewSchema,
  idempotencyKeySchema,
  uploadFieldsSchema,
} from './content-items.validation';

export interface UploadLimits {
  /** Bytes; the ZIP. */
  file: number;
  /** Bytes; the optional PNG icon. */
  icon: number;
  /** Where uploads stream to before they are stored (default: the OS temp directory). */
  tempRoot?: string;
}

export const DEFAULT_UPLOAD_LIMITS: UploadLimits = { file: 200 * 1024 * 1024, icon: 2 * 1024 * 1024 };

/** Mounted at /api/content-items. */
/** Supplied by the previews feature: resolves the ZIP set and returns a capability URL. */
export type CreatePreview = (itemId: string, channel: Channel) => Promise<{ token: string }>;

export function createContentItemsRouter(
  service: ContentItemsService,
  uploads: UploadService,
  provenance: ContentItemProvenanceService,
  overrides: Partial<UploadLimits> = {},
  createPreview?: CreatePreview,
): Router {
  const limits: UploadLimits = { ...DEFAULT_UPLOAD_LIMITS, ...overrides };
  const router = Router();
  const editorOnly = requireRole(EDITOR_ROLES);
  // Promotion and demotion release content to learners: bearer (MCP) tokens get 403 here (spec 024, CLT-182).
  const sessionOnly = requireSession();
  const noSignedInContributor: RequestHandler = (req, _res, next) => {
    const user = currentUser(req);
    if (user.credential === 'session' && user.role === 'contributor') {
      throw new ForbiddenError('A contributor signed in to the CMS cannot upload: an editor or an admin uploads, or a game developer with an upload token');
    }
    next();
  };

  // Git Issue #83 (decided 22 Dec 2026): a contributor signed in to the CMS no longer uploads (403, before the body is
  // read); editors and admins do, and so does any token (an `upload` token, whoever owns it, acting as a contributor, so
  // game developers' tokens keep working). Extraction into the public content store at upload time stays, an accepted
  // risk. The file streams to a temp file.
  router.post('/', noSignedInContributor, async (req, res) => {
    // Claim the Idempotency-Key before reading the body, so a racing retry never stores a second file.
    const header = req.header('idempotency-key');
    const claim = header === undefined ? undefined : await uploads.begin(idempotencyKeySchema.parse(header), currentUser(req).email);
    if (claim?.result.status === 'pending') {
      res.setHeader('Retry-After', '5');
      throw new ConflictError('An upload with this Idempotency-Key is still being processed. Retry shortly');
    }
    const parsed = await parseMultipart(req, {
      files: { file: limits.file, icon: limits.icon },
      ...(limits.tempRoot ? { tempRoot: limits.tempRoot } : {}),
    }).catch(
      async (error: unknown) => {
        if (claim) await uploads.abandon(claim);
        throw error;
      },
    );
    try {
      const checked = uploadFieldsSchema.safeParse(parsed.fields);
      if (!checked.success) {
        // Release the key before answering, so an immediate retry is not refused as "in progress".
        if (claim) await uploads.abandon(claim);
        throw checked.error;
      }
      const fields = checked.data;
      const result = await uploads.upload(fields, parsed.files, currentUser(req), claim);
      res.status(result.deduped ? 200 : 201).location(`${req.baseUrl}/${result.item.id}`).json(result);
    } finally {
      await parsed.cleanup();
    }
  });

  router.get('/', async (req, res) => {
    res.json(await service.list(contentItemFilterSchema.parse(req.query)));
  });

  // Superseded versions (spec 035): GET previews, DELETE removes them. Older than the newest 2 of their slot, development,
  // and unused by the last 10 revisions.
  router.get('/superseded', async (_req, res) => {
    res.json(await service.findSuperseded());
  });

  // Session-only (spec 083): removing versions deletes public pack files; a token cannot.
  router.delete('/superseded', sessionOnly, editorOnly, async (req, res) => {
    await service.removeSuperseded(currentUser(req).email);
    res.status(204).end();
  });

  router.get('/:id', async (req, res) => {
    const { id } = contentItemIdParamsSchema.parse(req.params);
    res.json(await service.get(id));
  });

  // Git Issue #58 (R-66): any staff role and token; people as ids and roles. The developer route is #59's.
  router.get('/:id/provenance', async (req, res) => {
    const { id } = contentItemIdParamsSchema.parse(req.params);
    res.json(await provenance.get(id, provenanceQuerySchema.parse(req.query)));
  });

  router.get('/:id/icon', async (req, res) => {
    const { id } = contentItemIdParamsSchema.parse(req.params);
    const icon = await service.icon(id);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.type(icon.contentType).send(Buffer.from(icon.bytes));
  });

  if (createPreview) {
    // Any role, but session-only (spec 083): the capability URL serves the packs publicly for 30 minutes.
    router.post('/:id/previews', sessionOnly, async (req, res) => {
      const { id } = contentItemIdParamsSchema.parse(req.params);
      const { channel } = createPreviewSchema.parse(req.body ?? {});
      const preview = await createPreview(id, channel);
      res.status(201).location(`/api/previews/${preview.token}/`).json(preview);
    });
  }

  router.patch('/:id', editorOnly, async (req, res) => {
    const { id } = contentItemIdParamsSchema.parse(req.params);
    res.json(await service.update(id, updateContentItemSchema.parse(req.body)));
  });

  // Spec 035 (CLT-213): one version. 204, or 200 with a "publish again" message after a forced delete of a live version.
  // Session-only (spec 083): a token cannot remove what the live revision points at.
  router.delete('/:id', sessionOnly, editorOnly, async (req, res) => {
    const { id } = contentItemIdParamsSchema.parse(req.params);
    const { force } = deleteVersionQuerySchema.parse(req.query);
    const result = await service.deleteVersion(id, { force, by: currentUser(req).email });
    if (!result.usedByLiveRevision) {
      res.status(204).end();
      return;
    }
    res.json({
      item: result.item,
      publicFilesKept: result.publicFilesKept,
      message:
        `Version ${String(result.item.version)} was deleted, but the live revision still uses it. Publish again so app ` +
        'users stop using it; its public files are kept until no recent revision uses them.',
    });
  });

  router.post('/:id/promotion', sessionOnly, editorOnly, async (req, res) => {
    const { id } = contentItemIdParamsSchema.parse(req.params);
    res.json(await service.promote(id, currentUser(req).email));
  });

  // ?dryRun=true previews the cascade without changing anything.
  router.post('/:id/demotion', sessionOnly, editorOnly, async (req, res) => {
    const { id } = contentItemIdParamsSchema.parse(req.params);
    const { dryRun } = demotionQuerySchema.parse(req.query);
    res.json(await service.demote(id, { dryRun, by: currentUser(req).email }));
  });

  return router;
}
