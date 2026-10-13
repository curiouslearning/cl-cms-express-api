import { Router } from 'express';
import { EDITOR_ROLES, requireRole } from '@/shared/auth/auth';
import type { PhonicsService } from './phonics.service';
import {
  createGraphemeSchema,
  createPhonemeSchema,
  createSoundSchema,
  createWordSchema,
  idParamsSchema,
  languageQuerySchema,
  soundParamsSchema,
  updateGraphemeSchema,
  updatePhonemeSchema,
  updateSoundSchema,
  updateWordSchema,
} from './phonics.validation';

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

/** Mounted at /api/graphemes: graphemes and their sounds. */
export function createGraphemesRouter(service: PhonicsService): Router {
  const router = Router();
  const editorOnly = requireRole(EDITOR_ROLES);

  router.get('/', async (req, res) => {
    res.json(await service.listGraphemes(languageQuerySchema.parse(req.query).language));
  });

  router.post('/', editorOnly, async (req, res) => {
    const created = await service.createGrapheme(createGraphemeSchema.parse(req.body));
    res.status(201).location(`${req.baseUrl}/${created.id}`).json(created);
  });

  router.get('/:id', async (req, res) => {
    res.json(await service.getGrapheme(idParamsSchema.parse(req.params).id));
  });

  router.patch('/:id', editorOnly, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    res.json(await service.updateGrapheme(id, updateGraphemeSchema.parse(req.body)));
  });

  router.delete('/:id', editorOnly, async (req, res) => {
    await service.deleteGrapheme(idParamsSchema.parse(req.params).id);
    res.status(204).end();
  });

  router.post('/:id/sounds', editorOnly, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const created = await service.addSound(id, createSoundSchema.parse(req.body));
    res.status(201).location(`${req.baseUrl}/${id}/sounds/${created.id}`).json(created);
  });

  router.patch('/:id/sounds/:soundId', editorOnly, async (req, res) => {
    const { id, soundId } = soundParamsSchema.parse(req.params);
    res.json(await service.updateSound(id, soundId, updateSoundSchema.parse(req.body)));
  });

  router.delete('/:id/sounds/:soundId', editorOnly, async (req, res) => {
    const { id, soundId } = soundParamsSchema.parse(req.params);
    await service.deleteSound(id, soundId);
    res.status(204).end();
  });

  return router;
}

/** Mounted at /api/words. */
export function createWordsRouter(service: PhonicsService): Router {
  const router = Router();
  const editorOnly = requireRole(EDITOR_ROLES);

  router.get('/', async (req, res) => {
    res.json(await service.listWords(languageQuerySchema.parse(req.query).language));
  });

  router.post('/', editorOnly, async (req, res) => {
    const created = await service.createWord(createWordSchema.parse(req.body));
    res.status(201).location(`${req.baseUrl}/${created.id}`).json(created);
  });

  router.get('/:id', async (req, res) => {
    res.json(await service.getWord(idParamsSchema.parse(req.params).id));
  });

  router.patch('/:id', editorOnly, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    res.json(await service.updateWord(id, updateWordSchema.parse(req.body)));
  });

  router.delete('/:id', editorOnly, async (req, res) => {
    await service.deleteWord(idParamsSchema.parse(req.params).id);
    res.status(204).end();
  });

  return router;
}
