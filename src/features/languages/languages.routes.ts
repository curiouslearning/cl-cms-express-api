import { Router } from 'express';
import { EDITOR_ROLES, requireRole } from '@/shared/auth/auth';
import { addStoredRecords } from '@/shared/http/stored';
import { STATES_PATH, stateMachineHandler } from '@/shared/state-machine';
import { languageStatus } from './languages.status';
import type { LanguagesService } from './languages.service';
import {
  changeStatusSchema,
  createLanguageSchema,
  languageCodeParamsSchema,
  listLanguagesQuerySchema,
  updateLanguageSchema,
} from './languages.validation';

/** Mounted at /api/languages. */
export function createLanguagesRouter(service: LanguagesService): Router {
  const router = Router();
  const editorOnly = requireRole(EDITOR_ROLES);

  // Before `/:code`: `_states` cannot be a language code (codes start with a letter or digit).
  router.get(STATES_PATH, stateMachineHandler(languageStatus));

  router.get('/', async (req, res) => {
    res.json(await service.list(listLanguagesQuerySchema.parse(req.query).status));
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

  router.post('/:code/status', editorOnly, async (req, res) => {
    const { code } = languageCodeParamsSchema.parse(req.params);
    res.json(await service.changeStatus(code, changeStatusSchema.parse(req.body).status));
  });

  router.post('/:code/seed-from-template', editorOnly, async (req, res) => {
    const { code } = languageCodeParamsSchema.parse(req.params);
    res.json(await service.seedFromTemplate(code));
  });

  router.delete('/:code', editorOnly, async (req, res) => {
    const { code } = languageCodeParamsSchema.parse(req.params);
    // The delete changed what these reviewers may see (Git Issue #178) and what these groups list (Git Issue #65), so the
    // audit entry is in their history too.
    const { reviewerIds, groupIds } = await service.remove(code);
    addStoredRecords(res, [...reviewerIds, ...groupIds]);
    res.status(204).end();
  });

  return router;
}
