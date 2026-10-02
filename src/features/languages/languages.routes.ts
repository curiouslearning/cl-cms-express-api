import { Router } from 'express';
import { EDITOR_ROLES, requireRole } from '@/shared/auth/auth';
import type { LanguagesService } from './languages.service';
import {
  createLanguageSchema,
  languageCodeParamsSchema,
  updateLanguageSchema,
} from './languages.validation';

/** Mounted at /api/languages. */
export function createLanguagesRouter(service: LanguagesService): Router {
  const router = Router();
  const editorOnly = requireRole(EDITOR_ROLES);

  router.get('/', async (_req, res) => {
    res.json(await service.list());
  });

  router.get('/:code', async (req, res) => {
    const { code } = languageCodeParamsSchema.parse(req.params);
    res.json(await service.get(code));
  });

  router.post('/', editorOnly, async (req, res) => {
    const created = await service.create(createLanguageSchema.parse(req.body));
    res.status(201).location(`${req.baseUrl}/${created.code}`).json(created);
  });

  router.patch('/:code', editorOnly, async (req, res) => {
    const { code } = languageCodeParamsSchema.parse(req.params);
    res.json(await service.update(code, updateLanguageSchema.parse(req.body)));
  });

  router.delete('/:code', editorOnly, async (req, res) => {
    const { code } = languageCodeParamsSchema.parse(req.params);
    await service.remove(code);
    res.status(204).end();
  });

  return router;
}
