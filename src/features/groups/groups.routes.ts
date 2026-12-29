import { Router } from 'express';
import { currentUser, EDITOR_ROLES, requireRole, requireSession } from '@/shared/auth/auth';
import type { GroupsService } from './groups.service';
import { createGroupSchema, expectedVersionQuerySchema, giveManifestSchema, groupManifestParamsSchema, groupParamsSchema, listGroupsQuerySchema, updateGroupSchema } from './groups.validation';

/**
 * Mounted at /api/groups (signed-in, Git Issue #65). Anyone on the staff reads; who gets which content is changed by a
 * signed-in editor only (R-05): bearer tokens get 403 before the role check. There is no delete: a code is never free
 * again.
 */
export function createGroupsRouter(service: GroupsService): Router {
  const router = Router();
  const signedInEditor = [requireSession(), requireRole(EDITOR_ROLES)];

  router.get('/', async (req, res) => {
    res.json({ items: await service.list(listGroupsQuerySchema.parse(req.query)) });
  });

  router.get('/:id', async (req, res) => {
    const { id } = groupParamsSchema.parse(req.params);
    res.json(await service.get(id));
  });

  router.post('/', ...signedInEditor, async (req, res) => {
    const created = await service.create(createGroupSchema.parse(req.body), currentUser(req).email);
    res.status(201).location(`/api/groups/${created.id}`).json(created);
  });

  router.patch('/:id', ...signedInEditor, async (req, res) => {
    const { id } = groupParamsSchema.parse(req.params);
    const { group } = await service.update(id, updateGroupSchema.parse(req.body), currentUser(req).email);
    res.json(group);
  });

  router.put('/:id/manifests/:manifestId', ...signedInEditor, async (req, res) => {
    const { id, manifestId } = groupManifestParamsSchema.parse(req.params);
    const { expectedVersion } = giveManifestSchema.parse(req.body ?? {});
    const { group } = await service.give(id, manifestId, expectedVersion, currentUser(req).email);
    res.json(group);
  });

  // 200 with the group, not 204: the screen needs the new version (contracts/rest-api.md).
  router.delete('/:id/manifests/:manifestId', ...signedInEditor, async (req, res) => {
    const { id, manifestId } = groupManifestParamsSchema.parse(req.params);
    const { expectedVersion } = expectedVersionQuerySchema.parse(req.query);
    const { group } = await service.take(id, manifestId, expectedVersion, currentUser(req).email);
    res.json(group);
  });

  return router;
}
