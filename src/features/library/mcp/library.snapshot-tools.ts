import { defineTool, mayCall, type RegisteredTool } from '@/features/mcp';
import { NotFoundError } from '@/shared/http/errors';
import {
  createSnapshotInputSchema,
  createSnapshotOutputSchema,
  getSnapshotInputSchema,
  pageInputSchema,
  snapshotDetailSchema,
  snapshotPageSchema,
} from './library.tool-schemas';
import { requireLanguage, type LibraryToolDeps } from './library.tool-support';

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true } as const;

/** The author is shown to editors only, as on REST: an `edit` token whose owner has an editor role (the registry's rule). */
const showsAuthor = (ctx: Parameters<typeof mayCall>[0]): boolean => mayCall(ctx, 'edit');

/** The snapshot tools: the two reads and `library_create_snapshot`. */
export function snapshotTools(deps: LibraryToolDeps): RegisteredTool[] {
  const { snapshots } = deps.library;
  return [
    defineTool({
      name: 'library_list_snapshots',
      title: 'List library snapshots',
      description:
        'The immutable snapshots of a language library, newest first, with their per-type counts. The author (createdBy) is shown only to an edit token whose owner has an editor role; an upload token, or an edit token owned by a contributor, sees null.',
      inputSchema: pageInputSchema,
      outputSchema: snapshotPageSchema,
      annotations: READ,
      requires: 'read',
      handler: async (ctx, input) => {
        await requireLanguage(deps, input.language);
        return snapshots.list(input.language, input.limit, input.offset, showsAuthor(ctx));
      },
    }),
    defineTool({
      name: 'library_get_snapshot',
      title: 'Get a library snapshot',
      description:
        'One snapshot with every item (asset id, type, key, text, fingerprints). Name it by id, or ask for the latest of a language with {"latest": true, "language": "sw"}. createdBy as in library_list_snapshots.',
      inputSchema: getSnapshotInputSchema,
      outputSchema: snapshotDetailSchema,
      annotations: READ,
      requires: 'read',
      handler: async (ctx, input) => {
        const showAuthor = showsAuthor(ctx);
        if (input.id !== undefined) return snapshots.get(input.id, showAuthor);
        if (input.language === undefined) throw new NotFoundError('No snapshot named');
        await requireLanguage(deps, input.language);
        return snapshots.latest(input.language, showAuthor);
      },
    }),
    defineTool({
      name: 'library_create_snapshot',
      title: 'Create a library snapshot',
      description:
        'Freezes the current library of a language as an immutable snapshot and returns it with all its items. If nothing changed since the latest snapshot, no new one is made: the latest is returned with unchanged: true.',
      inputSchema: createSnapshotInputSchema,
      outputSchema: createSnapshotOutputSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
      requires: 'edit',
      handler: async (ctx, input) => {
        await requireLanguage(deps, input.language);
        const { snapshot, created } = await snapshots.create(input.language, ctx.user.email);
        if (created) ctx.touched([snapshot.id], 'snapshotId');
        return { ...snapshot, unchanged: !created };
      },
    }),
  ];
}
