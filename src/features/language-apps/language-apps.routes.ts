import { Router } from 'express';
import { languageCodeParamsSchema } from '@/features/languages';
import { currentUser, EDITOR_ROLES, requireRole } from '@/shared/auth/auth';
import type { LanguageAppOverridesService } from './language-apps.overrides';
import { languageAppParamsSchema, setAppOrderSchema, setAppStateSchema, setAppTitleSchema } from './language-apps.validation';

/**
 * Mounted at /api/languages (signed-in), next to the languages feature's own routes (spec 035, CLT-213). Anyone signed
 * in reads; editors change. Bearer tokens may change too (the MCP tools of CLT-236).
 */
export function createLanguageAppsRouter(service: LanguageAppOverridesService): Router {
  const router = Router();
  const editorOnly = requireRole(EDITOR_ROLES);

  router.get('/:code/apps', async (req, res) => {
    const { code } = languageCodeParamsSchema.parse(req.params);
    res.json(await service.list(code));
  });

  router.put('/:code/apps/order', editorOnly, async (req, res) => {
    const { code } = languageCodeParamsSchema.parse(req.params);
    const { appKeys } = setAppOrderSchema.parse(req.body);
    res.json(await service.setOrder(code, appKeys, currentUser(req).email));
  });

  router.put('/:code/apps/:appKey/state', editorOnly, async (req, res) => {
    const { code, appKey } = languageAppParamsSchema.parse(req.params);
    const { state } = setAppStateSchema.parse(req.body);
    res.json(await service.setState(code, appKey, state, currentUser(req).email));
  });

  router.put('/:code/apps/:appKey/title', editorOnly, async (req, res) => {
    const { code, appKey } = languageAppParamsSchema.parse(req.params);
    const { title } = setAppTitleSchema.parse(req.body);
    res.json(await service.setTitle(code, appKey, title, currentUser(req).email));
  });

  router.delete('/:code/apps/:appKey/override', editorOnly, async (req, res) => {
    const { code, appKey } = languageAppParamsSchema.parse(req.params);
    await service.reset(code, appKey, currentUser(req).email);
    // Not `res.status(…)`: the live-version guard of this folder flags any `.status` text (spec 029).
    res.statusCode = 204;
    res.end();
  });

  return router;
}
