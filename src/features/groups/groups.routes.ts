import { Router, type Response } from 'express';
import { currentUser, EDITOR_ROLES, requireRole, requireSession } from '@/shared/auth/auth';
import { addStoredRecords, markNothingStored } from '@/shared/http/stored';
import type { GroupChange, GroupsService } from './groups.service';
import { createGroupSchema, expectedVersionQuerySchema, giveManifestSchema, groupManifestParamsSchema, groupParamsSchema, listGroupsQuerySchema, updateGroupSchema } from './groups.validation';

/**
 * Mounted at /api/groups (signed-in, Git Issue #65). Anyone on the staff reads; who gets which content is changed by a
 * signed-in editor only (R-05): bearer tokens get 403 before the role check. There is no delete: a code is never free
 * again.
 */
export function createGroupsRouter(service: GroupsService): Router {
  const router = Router();
  const signedInEditor = [requireSession(), requireRole(EDITOR_ROLES)];

  /** Answers a change, telling the audit log what the path does not say: nothing was stored, or a manifest was replaced. */
  const answer = (res: Response, { group, stored, replaced }: GroupChange): void => {
    if (!stored) markNothingStored(res);
    if (replaced !== undefined) addStoredRecords(res, [replaced]);
    res.json(group);
  };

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
    answer(res, await service.update(id, updateGroupSchema.parse(req.body), currentUser(req).email));
  });

  router.put('/:id/manifests/:manifestId', ...signedInEditor, async (req, res) => {
    const { id, manifestId } = groupManifestParamsSchema.parse(req.params);
    const { expectedVersion } = giveManifestSchema.parse(req.body ?? {});
    answer(res, await service.give(id, manifestId, expectedVersion, currentUser(req).email));
  });

  // 200 with the group, not 204: the screen needs the new version (contracts/rest-api.md).
  router.delete('/:id/manifests/:manifestId', ...signedInEditor, async (req, res) => {
    const { id, manifestId } = groupManifestParamsSchema.parse(req.params);
    const { expectedVersion } = expectedVersionQuerySchema.parse(req.query);
    answer(res, await service.take(id, manifestId, expectedVersion, currentUser(req).email));
  });

  return router;
}
