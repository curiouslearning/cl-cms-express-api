import { defineTool, withNextStep, type ToolModule } from '@/features/mcp';
import { NotFoundError } from '@/shared/http/errors';
import type { RecordingWorklistService } from '../recording-worklist.service';
import { recordingWorklistInput, recordingWorklistOutput } from './recording-worklist.tool-schemas';

/** The worklist's read tool (Git Issue #41): the service the REST route calls. */
export function recordingWorklistTools(service: RecordingWorklistService): ToolModule {
  return {
    tools: [
      defineTool({
        name: 'recording_worklist_get',
        title: 'What a language still needs recorded',
        description:
          "What still needs a recording in a language: every letter, syllable, word and sentence of its library that is not fully recorded, those a game switched on in the language needs first, with the games that need each. A letter names its unrecorded sounds. A page at a time (limit, offset), narrowed by type or neededBy; counts and games describe the whole worklist. The list is worked out at each call, so it is shorter after an accepted recording: read again from offset 0 then, not from the next page. Send a recording with library_set_audio: it waits as a draft (pendingDraft, on the item or on the letter's sound) and stays here until a person accepts it. toCreate says how many items of which kind (type, tag, longest text) the games ask for that the library does not have: ask a person which, do not make them up. Stores nothing.",
        inputSchema: recordingWorklistInput,
        outputSchema: recordingWorklistOutput,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
        requires: 'read',
        handler: async (_ctx, { language, ...query }) => {
          try {
            return await service.get(language, query);
          } catch (error: unknown) {
            if (error instanceof NotFoundError) throw withNextStep(error, 'Check the language code with languages_list.');
            throw error;
          }
        },
      }),
    ],
  };
}
