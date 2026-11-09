import { defineTool, type RegisteredTool } from '@/features/mcp';
import { EDITOR_ROLES } from '@/shared/auth/auth';
import { NotFoundError } from '@/shared/http/errors';
import {
  getSnapshotInputSchema,
  pageInputSchema,
  snapshotDetailSchema,
  snapshotPageSchema,
} from './library.tool-schemas';
import { requireLanguage, type LibraryToolDeps } from './library.tool-support';

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true } as const;

/** The snapshot tools: reads here, `library_create_snapshot` (T021) beside them. */
export function snapshotTools(deps: LibraryToolDeps): RegisteredTool[] {
  const { snapshots } = deps.library;
  return [
    defineTool({
      name: 'library_list_snapshots',
      title: 'List library snapshots',
      description:
        'The immutable snapshots of a language library, newest first, with their per-type counts. The author (createdBy) is shown only to an edit token; an upload token sees null.',
      inputSchema: pageInputSchema,
      outputSchema: snapshotPageSchema,
      annotations: READ,
      requires: 'read',
      handler: async (ctx, input) => {
        await requireLanguage(deps, input.language);
        return snapshots.list(input.language, input.limit, input.offset, EDITOR_ROLES.includes(ctx.role));
      },
    }),
    defineTool({
      name: 'library_get_snapshot',
      title: 'Get a library snapshot',
      description:
        'One snapshot with every item (asset id, type, key, text, fingerprints). Name it by id, or ask for the latest of a language with {"latest": true, "language": "sw"}.',
      inputSchema: getSnapshotInputSchema,
      outputSchema: snapshotDetailSchema,
      annotations: READ,
      requires: 'read',
      handler: async (ctx, input) => {
        const showAuthor = EDITOR_ROLES.includes(ctx.role);
        if (input.id !== undefined) return snapshots.get(input.id, showAuthor);
        if (input.language === undefined) throw new NotFoundError('No snapshot named');
        await requireLanguage(deps, input.language);
        return snapshots.latest(input.language, showAuthor);
      },
    }),
  ];
}
