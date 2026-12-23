import { z } from 'zod';
import { defineTool, type RegisteredTool } from '@/features/mcp';
import { NotFoundError } from '@/shared/http/errors';
import { toolSoundSchema, toToolSound } from './asset-types/sounds';
import type { ReferenceResolver } from './library.references';
import { referenceError } from './library.references';
import { exactlyOne, ONE_OF_MESSAGE, refShape, type AssetRef } from './library.tool-schemas';
import { resolveAssetId, withUsagesOnReferenced, type LibraryToolDeps } from './library.tool-support';

const phoneme = z.string().trim().min(1).max(100).describe('The phoneme, by label (for example "ʃ") or by id. It must be a phoneme of the grapheme\'s language.');
const soundId = z.uuid().describe('The id of the sound (from the grapheme: library_get_asset, detail.sounds[].id).');
const sortOrder = z.number().int().min(0).max(1_000_000).describe('Position among the grapheme\'s sounds, 0 first.');

const graphemeRef = <S extends z.ZodRawShape>(shape: S) =>
  z.object({ ...refShape, ...shape }).strict().refine((value) => exactlyOne(value as AssetRef), { message: ONE_OF_MESSAGE });

/** Add, change and remove the sounds (grapheme-phoneme pairs) of a grapheme. */
export function soundTools(deps: LibraryToolDeps, resolver: ReferenceResolver): RegisteredTool[] {
  const { phonics } = deps;

  /** The grapheme's id and language: the reference must name a live grapheme. */
  const grapheme = async (ref: AssetRef): Promise<{ id: string; language: string }> => {
    const id = await resolveAssetId(deps, ref);
    const row = await deps.findAssetById(id);
    if (!row) throw new NotFoundError(`Library asset "${id}" not found`);
    // Another type of asset is not a grapheme: as far as this tool goes, there is no such grapheme.
    if (row.type !== 'grapheme') throw new NotFoundError(`Grapheme "${ref.key ?? ref.id ?? id}" not found`);
    return { id, language: row.languageCode };
  };

  /** The text of the grapheme, for the `graphemeText` of the sound the tool answers with (the read tools show it too). */
  const graphemeText = async (id: string, base: string): Promise<string> => (await phonics.getGrapheme(id, base)).text;

  const phonemeId = async (language: string, value: string): Promise<string> => {
    const [resolution] = await resolver.resolveAll(language, [{ slot: 'grapheme.sound', value }]);
    if (resolution?.kind === 'resolved') return resolution.id;
    throw referenceError(['phoneme'], resolution ?? { kind: 'unresolved', reason: 'not resolved' });
  };

  return [
    defineTool({
      name: 'library_add_grapheme_sound',
      title: 'Add a sound to a grapheme',
      description:
        'Adds a sound (the grapheme making a phoneme) to a grapheme named by "id" or "key", after its existing sounds. The phoneme is a label or an id. A grapheme cannot have the same phoneme twice (CONFLICT).',
      inputSchema: graphemeRef({ phoneme }),
      outputSchema: toolSoundSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
      requires: 'edit',
      handler: async (ctx, input) => {
        const target = await grapheme(input);
        const sound = await phonics.addSound(target.id, { phonemeId: await phonemeId(target.language, input.phoneme) }, ctx.publicBase);
        ctx.touched([target.id]);
        return toToolSound(sound, await graphemeText(target.id, ctx.publicBase), ctx.publicBase);
      },
    }),
    defineTool({
      name: 'library_update_grapheme_sound',
      title: 'Change a grapheme sound',
      description: 'Changes the phoneme (label or id) and/or the order of one sound of a grapheme named by "id" or "key". Give "soundId" and at least one of "phoneme" and "sortOrder".',
      inputSchema: graphemeRef({ soundId, phoneme: phoneme.optional(), sortOrder: sortOrder.optional() }),
      outputSchema: toolSoundSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
      requires: 'edit',
      handler: async (ctx, input) => {
        const target = await grapheme(input);
        const sound = await phonics.updateSound(
          target.id,
          input.soundId,
          {
            ...(input.phoneme === undefined ? {} : { phonemeId: await phonemeId(target.language, input.phoneme) }),
            ...(input.sortOrder === undefined ? {} : { sortOrder: input.sortOrder }),
          },
          ctx.publicBase,
        );
        ctx.touched([target.id]);
        return toToolSound(sound, await graphemeText(target.id, ctx.publicBase), ctx.publicBase);
      },
    }),
    defineTool({
      name: 'library_remove_grapheme_sound',
      title: 'Remove a sound from a grapheme',
      description:
        'Removes one sound (and its audio) from a grapheme named by "id" or "key". Refused while an app content uses the sound (REFERENCED, with the usages) or a word segment uses it (CONFLICT: change the word first); a sound with a recording the apps are served is FORBIDDEN (a person signed in to the CMS removes it). This cannot be undone.',
      inputSchema: graphemeRef({ soundId }),
      outputSchema: z.object({ removed: z.literal(true) }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
      requires: 'edit',
      handler: async (ctx, input) => {
        const target = await grapheme(input);
        await withUsagesOnReferenced(deps, target.id, () => phonics.removeSound(target.id, input.soundId, ctx.user));
        ctx.touched([target.id]);
        return { removed: true as const };
      },
    }),
  ];
}
