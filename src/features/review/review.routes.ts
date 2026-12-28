import { Router } from 'express';
import { currentUser, requireRole, REVIEWER_ROLES } from '@/shared/auth/auth';
import { publicBaseOf } from '@/shared/http/public-base';
import type { ReviewService } from './review.service';
import { assetsQuerySchema, gamesQuerySchema } from './review.validation';

/**
 * Mounted at /api/review (session, `reviewers: true`). Reads only. Every route names its reviewer role; staff have the
 * full pages and are refused here.
 */
export function createReviewRouter(service: ReviewService, publicApiBase: string | undefined): Router {
  const router = Router();

  router.get('/languages', requireRole(REVIEWER_ROLES), async (req, res) => {
    res.json(await service.languages(currentUser(req)));
  });

  router.get('/assets', requireRole(['asset-reviewer']), async (req, res) => {
    const query = assetsQuerySchema.parse(req.query);
    res.json(await service.assets(currentUser(req), query, publicBaseOf(req, publicApiBase)));
  });

  router.get('/games', requireRole(['game-reviewer']), async (req, res) => {
    const { language } = gamesQuerySchema.parse(req.query);
    res.json(await service.games(currentUser(req), language));
  });

  return router;
}
