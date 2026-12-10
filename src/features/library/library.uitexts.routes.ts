import type { Router } from 'express';
import { currentUser, EDITOR_ROLES, requireRole, requireSession } from '@/shared/auth/auth';
import type { UiTextsService } from './library.uitexts.service';
import { idParamsSchema, importUiTextsSchema, languageQuerySchema } from './library.validation';

/**
 * UI text's own routes (Git Issue #43), declared before the shared text asset routes of /api/ui-texts: the import of
 * the English file (a preview that writes nothing, then the import; editors), the approval of a translation (an
 * editor's signed-in session), the audit and a language's file for the app (anyone signed in, PIN P7).
 */
export const uiTextRoutes =
  (service: UiTextsService) =>
  (router: Router): void => {
    const editorOnly = requireRole(EDITOR_ROLES);
    router.post('/import/preview', editorOnly, async (req, res) => {
      res.json(await service.previewImport(importUiTextsSchema.parse(req.body)));
    });
    router.post('/import', editorOnly, async (req, res) => {
      res.json(await service.importSource(importUiTextsSchema.parse(req.body)));
    });
    // Like publishing, a token (Claude's included) can't approve: only someone signed in to the CMS.
    router.post('/:id/approval', requireSession(), editorOnly, async (req, res) => {
      const { id } = idParamsSchema.parse(req.params);
      res.json(await service.approve(id, currentUser(req).email));
    });
    router.get('/audit', async (_req, res) => {
      res.json(await service.audit());
    });
    router.get('/export', async (req, res) => {
      const file = await service.exportFile(languageQuerySchema.parse(req.query).language);
      res.attachment(file.fileName).send(file.text);
    });
  };
