import { Router, type RequestHandler, type Response } from 'express';
import { CONTENT_SCHEMA_VERSION_HEADER } from '@/features/apps';
import { languageAppParamsSchema } from '@/features/language-apps';
import { requireSession } from '@/shared/auth/auth';
import { NotFoundError } from '@/shared/http/errors';
import { safeEntryPath } from './previews.extract';
import { mimeForPath, withStorageStandIn } from './previews.html';
import { DRAFT_CONTENT_FILE, type PreviewsService } from './previews.service';
import { createDraftPreviewSchema } from './previews.validation';

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/**
 * Uploaded game code runs here, so it is sandboxed into an opaque origin: it cannot read API
 * responses, and the session cookie is never attached to its requests. Only the CMS may frame it.
 */
const PREVIEW_CSP = [
  'sandbox allow-scripts allow-pointer-lock allow-popups',
  "default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:",
  "frame-ancestors 'self'",
].join('; ');

const sandboxed = (res: Response): void => {
  res.setHeader('Content-Security-Policy', PREVIEW_CSP);
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
};

const tokenFrom = (value: unknown): string => {
  if (typeof value !== 'string' || !TOKEN.test(value)) throw new NotFoundError('This preview does not exist or has expired');
  return value;
};

/**
 * Mounted at /api/previews, public: the unguessable token is the capability. `draftDocumentLimit` counts the reads of a
 * draft's gameplay document: each one resolves the whole document against the library, so it is not free like a file.
 */
export function createPreviewsRouter(service: PreviewsService, draftDocumentLimit: RequestHandler): Router {
  // Strict routing tells "/:token" (redirect) apart from "/:token/" (entry).
  const router = Router({ strict: true });

  router.get('/:token', (req, res) => {
    res.redirect(302, `${req.baseUrl}/${tokenFrom(req.params.token)}/`);
  });

  router.get('/:token/', async (req, res) => {
    const pkg = await service.open(tokenFrom(req.params.token));
    const html = pkg.indexPath === null ? undefined : pkg.files.get(pkg.indexPath);
    if (!html) throw new NotFoundError('This preview has no entry page');
    sandboxed(res);
    const page = Buffer.from(html);
    res.type('text/html; charset=utf-8').send(pkg.draft ? withStorageStandIn(page.toString('utf8')) : page);
  });

  router.get('/:token/*path', async (req, res) => {
    const token = tokenFrom(req.params.token);
    const segments: unknown = req.params.path;
    const requested = Array.isArray(segments) ? segments.join('/') : String(segments);
    const file = safeEntryPath(requested);
    // Git Issue #57: a draft's gameplay document, with the library as it is at this read. Counted here, on the decoded
    // path, so no other spelling of it gets around the limit; over the limit this throws the 429.
    if (file === DRAFT_CONTENT_FILE) draftDocumentLimit(req, res, () => undefined);
    const draft = file === DRAFT_CONTENT_FILE ? await service.draftDocument(token) : undefined;
    if (draft) {
      sandboxed(res);
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Expose-Headers', CONTENT_SCHEMA_VERSION_HEADER);
      if (draft.schemaVersion !== null) res.setHeader(CONTENT_SCHEMA_VERSION_HEADER, draft.schemaVersion);
      res.json(draft.document);
      return;
    }
    const pkg = await service.open(token);
    const data = file === null ? undefined : pkg.files.get(file);
    if (file === null || !data) throw new NotFoundError('No such file in this preview');
    sandboxed(res);
    // The sandboxed document has an opaque origin, so its own fetch() calls need CORS; no credentials are involved.
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.type(mimeForPath(file)).send(Buffer.from(data));
  });

  return router;
}

/**
 * Mounted at /api/languages (signed-in): a game of the language with the library as it is now (Git Issue #57). Any staff
 * role, but session-only, as `POST /api/content-items/:id/previews`: the capability URL is public for 30 minutes.
 */
export function createDraftPreviewsRouter(service: PreviewsService): Router {
  const router = Router();

  router.post('/:code/apps/:appKey/previews', requireSession(), async (req, res) => {
    const { code, appKey } = languageAppParamsSchema.parse(req.params);
    const { contentId } = createDraftPreviewSchema.parse(req.body ?? {});
    const preview = await service.createDraft({ langCode: code, appKey, contentId });
    res.status(201).location(`/api/previews/${preview.token}/`).json(preview);
  });

  return router;
}
