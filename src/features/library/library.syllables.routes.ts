import { Router } from 'express';
import { EDITOR_ROLES, requireRole } from '@/shared/auth/auth';
import { sendFile, withFile, type MediaLimits } from '@/shared/http/media-types';
import type { LibraryMedia } from './library.media';
import type { SyllablesService } from './library.service';
import { createSyllableSchema, idParamsSchema, languageQuerySchema, updateSyllableSchema } from './library.validation';

/** Mounted at /api/syllables: reads need a signed-in user, writes an editor. */
export function createSyllablesRouter(
  service: SyllablesService,
  media: LibraryMedia,
  limits: MediaLimits,
  usages: (id: string) => Promise<unknown[]>,
): Router {
  const router = Router();
  const editorOnly = requireRole(EDITOR_ROLES);

  router.get('/', async (req, res) => {
    res.json(await service.list(languageQuerySchema.parse(req.query).language));
  });

  router.post('/', editorOnly, async (req, res) => {
    const created = await service.create(createSyllableSchema.parse(req.body));
    res.status(201).location(`${req.baseUrl}/${created.id}`).json(created);
  });

  router.get('/:id', async (req, res) => {
    res.json(await service.get(idParamsSchema.parse(req.params).id));
  });

  router.patch('/:id', editorOnly, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    res.json(await service.update(id, updateSyllableSchema.parse(req.body)));
  });

  router.delete('/:id', editorOnly, async (req, res) => {
    await media.deleteSyllable(idParamsSchema.parse(req.params).id);
    res.status(204).end();
  });

  router.get('/:id/usages', async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    await service.get(id);
    res.json(await usages(id));
  });

  router.put('/:id/audio', editorOnly, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    res.json(await withFile(req, limits, (file) => media.putSyllableAudio(id, file)));
  });

  router.get('/:id/audio', async (req, res) => {
    sendFile(res, await media.syllableAudio(idParamsSchema.parse(req.params).id));
  });

  router.delete('/:id/audio', editorOnly, async (req, res) => {
    await media.deleteSyllableAudio(idParamsSchema.parse(req.params).id);
    res.status(204).end();
  });

  return router;
}
