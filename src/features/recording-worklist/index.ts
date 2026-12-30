// The recording and upload worklist (Git Issue #41, F5): what still needs a recording in a language, from the library's
// items missing audio and the checks of the games switched on there. A read model: no table, no write route. A file is
// uploaded onto an item through the item's own audio route.
import type { Router } from 'express';
import { createRecordingWorklistRouter } from './recording-worklist.routes';
import type { RecordingWorklistService } from './recording-worklist.service';

/** The router, mounted at /api/languages. */
export function recordingWorklistModule(service: RecordingWorklistService): Router {
  return createRecordingWorklistRouter(service);
}

export { recordingWorklistTools } from './mcp/recording-worklist.tools';
export { createRecordingWorklistService } from './recording-worklist.service';
export type { RecordingWorklistDeps, RecordingWorklistService } from './recording-worklist.service';
export type { RecordingWorklist, WorklistGame, WorklistItem, WorklistToCreate } from './recording-worklist.types';
