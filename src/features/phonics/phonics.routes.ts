import { Router } from 'express';
import { EDITOR_ROLES, requireRole } from '@/shared/auth/auth';
import type { PhonicsService } from './phonics.service';
import { createPhonemeSchema, idParamsSchema, languageQuerySchema, updatePhonemeSchema } from './phonics.validation';

/** Mounted at /api/phonemes. */
export function createPhonemesRouter(service: PhonicsService): Router {
  const router = Router();
  const editorOnly = requireRole(EDITOR_ROLES);

  router.get('/', async (req, res) => {
    res.json(await service.listPhonemes(languageQuerySchema.parse(req.query).language));
  });

  router.post('/', editorOnly, async (req, res) => {
    const created = await service.createPhoneme(createPhonemeSchema.parse(req.body));
    res.status(201).location(`${req.baseUrl}/${created.id}`).json(created);
  });

  router.patch('/:id', editorOnly, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    res.json(await service.updatePhoneme(id, updatePhonemeSchema.parse(req.body)));
  });

  router.delete('/:id', editorOnly, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    await service.deletePhoneme(id);
    res.status(204).end();
  });

  return router;
}
