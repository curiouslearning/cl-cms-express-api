import { Router } from 'express';
import { languageCodeParamsSchema } from '@/features/languages';
import type { RecordingWorklistService } from './recording-worklist.service';
import { worklistQuerySchema } from './recording-worklist.validation';

/** Mounted at /api/languages (signed-in), next to the languages feature's own routes. Every staff role reads it. */
export function createRecordingWorklistRouter(service: RecordingWorklistService): Router {
  const router = Router();

  router.get('/:code/worklist', async (req, res) => {
    const { code } = languageCodeParamsSchema.parse(req.params);
    res.json(await service.get(code, worklistQuerySchema.parse(req.query)));
  });

  return router;
}
