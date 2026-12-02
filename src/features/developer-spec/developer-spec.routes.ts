import { Router } from 'express';
import { NotFoundError } from '@/shared/http/errors';
import { publicBaseOf } from '@/shared/http/public-base';
import type { DeveloperSpec } from './developer-spec.types';
import { documentParamsSchema } from './developer-spec.validation';

export interface DeveloperSpecRoutesDeps {
  spec: DeveloperSpec;
  /** PUBLIC_API_BASE: the origin of the URLs in the index (else the request's origin). */
  publicApiBase?: string | undefined;
}

/** The message of an unknown id, listing the ids that exist (REST and the MCP tool say the same). */
export const unknownDocument = (spec: DeveloperSpec, id: string): NotFoundError =>
  new NotFoundError(`No developer spec document "${id}". The documents are: ${spec.documents.map((document) => document.id).join(', ')}.`);

/** Mounted at /api/public/developer-spec, public (CLT-131): the index and each document's Markdown. */
export function createDeveloperSpecRouter({ spec, publicApiBase }: DeveloperSpecRoutesDeps): Router {
  const router = Router();

  router.get('/', (req, res) => {
    res.json({ documents: spec.summaries(publicBaseOf(req, publicApiBase)) });
  });

  router.get('/:id', (req, res) => {
    const { id } = documentParamsSchema.parse(req.params);
    const document = spec.find(id);
    if (!document) throw unknownDocument(spec, id);
    // Express adds the ETag and answers 304 to a matching If-None-Match; the mount sets Cache-Control: no-cache.
    res.type('text/markdown; charset=utf-8').set('Content-Disposition', 'inline').send(document.markdown);
  });

  return router;
}
