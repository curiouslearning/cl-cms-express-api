import { Router, type Response } from 'express';
import { NotFoundError } from '@/shared/http/errors';
import { safeEntryPath } from './previews.extract';
import { mimeForPath } from './previews.html';
import type { PreviewsService } from './previews.service';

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

/** Mounted at /api/previews, public: the unguessable token is the capability. */
export function createPreviewsRouter(service: PreviewsService): Router {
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
    res.type('text/html; charset=utf-8').send(Buffer.from(html));
  });

  router.get('/:token/*path', async (req, res) => {
    const pkg = await service.open(tokenFrom(req.params.token));
    const segments: unknown = req.params.path;
    const requested = Array.isArray(segments) ? segments.join('/') : String(segments);
    const file = safeEntryPath(requested);
    const data = file === null ? undefined : pkg.files.get(file);
    if (file === null || !data) throw new NotFoundError('No such file in this preview');
    sandboxed(res);
    // The sandboxed document has an opaque origin, so its own fetch() calls need CORS; no credentials are involved.
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.type(mimeForPath(file)).send(Buffer.from(data));
  });

  return router;
}
