import { Router } from 'express';
import { currentUser, EDITOR_ROLES, hasRole, requireRole, requireSession } from '@/shared/auth/auth';
import { addStoredRecords } from '@/shared/http/stored';
import type { ReviewAssignmentsService } from './review-assignments.service';
import {
  answerSchema,
  assignmentParamsSchema,
  checkParamsSchema,
  createAssignmentSchema,
  itemParamsSchema,
  listAssignmentsQuerySchema,
  updateAssignmentSchema,
} from './review-assignments.validation';

/**
 * Mounted at /api/review-assignments (signed-in, Git Issue #62). Anyone on the staff reads, only an editor sees names;
 * who can be assigned, a change and an answer need a signed-in session (R-05): a token cannot review for a person.
 */
export function createReviewAssignmentsRouter(service: ReviewAssignmentsService): Router {
  const router = Router();
  const signedInEditor = [requireSession(), requireRole(EDITOR_ROLES)];
  const viewerOf = (req: Parameters<typeof currentUser>[0]) => ({ id: currentUser(req).id, names: hasRole(currentUser(req), EDITOR_ROLES) });

  router.get('/', async (req, res) => {
    res.json(await service.list(listAssignmentsQuerySchema.parse(req.query), viewerOf(req)));
  });

  router.get('/reviewers', ...signedInEditor, async (_req, res) => {
    res.json(await service.reviewers());
  });

  router.post('/', requireRole(EDITOR_ROLES), async (req, res) => {
    const { reviewerId, ...input } = createAssignmentSchema.parse(req.body);
    const created = await service.create({ ...input, reviewer: { id: reviewerId } }, currentUser(req));
    res.status(201).location(`/api/review-assignments/${created.assignment.id}`).json(created);
  });

  router.get('/:id', async (req, res) => {
    const { id } = assignmentParamsSchema.parse(req.params);
    res.json(await service.get(id, viewerOf(req)));
  });

  router.patch('/:id', ...signedInEditor, async (req, res) => {
    const { id } = assignmentParamsSchema.parse(req.params);
    res.json(await service.update(id, updateAssignmentSchema.parse(req.body), currentUser(req)));
  });

  router.get('/:id/items/:assetId', async (req, res) => {
    const { id, assetId } = itemParamsSchema.parse(req.params);
    res.json(await service.item(id, assetId, viewerOf(req)));
  });

  router.put('/:id/checks/:checkId/answer', ...signedInEditor, async (req, res) => {
    const { id, checkId } = checkParamsSchema.parse(req.params);
    const { assignment, about } = await service.answer(id, checkId, answerSchema.parse(req.body), currentUser(req));
    // The review it adds is found by its asset and its recording, as one set in the library is.
    addStoredRecords(res, about);
    res.json(assignment);
  });

  return router;
}
