import { z } from 'zod';
import { defineTool, type RegisteredTool } from '@/features/mcp';
import { NotFoundError } from '@/shared/http/errors';
import { acceptedTypes, type MediaKind } from '@/shared/http/media-types';
import type { AssetMediaAdapter, AssetTypeAdapter } from './asset-types/adapter';
import { assetDetailSchema, exactlyOne, ONE_OF_MESSAGE, refShape, type AssetRef } from './library.tool-schemas';
import { detailWithAbsoluteUrls, invalidField, resolveAssetId, withBase64File, type LibraryToolDeps } from './library.tool-support';

const soundId = z.uuid().describe('The sound that holds the audio: required for a grapheme (library_get_asset lists detail.sounds[].id), not allowed for other types.');
const dataBase64 = (kind: MediaKind) =>
  z.string().describe(`The ${kind} file, base64-encoded (standard alphabet, padded). At most 5 MB decoded; an empty file is refused.`);
const mimeType = (kind: MediaKind) => z.string().trim().min(1).max(100).describe(`The file's type: ${acceptedTypes(kind).split(', ').join(', ')}.`);

const assetRef = <S extends z.ZodRawShape>(shape: S) =>
  z.object({ ...refShape, ...shape }).strict().refine((value) => exactlyOne(value as AssetRef), { message: ONE_OF_MESSAGE });

/** `library_set_audio` and `library_remove_audio`: audio of the adapters that have it. */
export function mediaTools(deps: LibraryToolDeps, adapters: readonly AssetTypeAdapter[]): RegisteredTool[] {
  const byType = new Map(adapters.map((adapter) => [adapter.type, adapter]));
  const typesWith = (member: 'audio' | 'image'): string => adapters.filter((a) => a[member]).map((a) => a.type).join(', ');

  /** The asset's id, its language and the media adapter of its type: a type without that media is a VALIDATION error. */
  const target = async (ref: AssetRef, member: 'audio' | 'image'): Promise<{ id: string; language: string; media: AssetMediaAdapter }> => {
    const id = await resolveAssetId(deps, ref);
    const row = await deps.findAssetById(id);
    if (!row) throw new NotFoundError(`Library asset "${id}" not found`);
    const media = byType.get(row.type)?.[member];
    if (!media) throw invalidField('id', `"${row.key}" is a ${row.type}: ${member} is only available for ${typesWith(member)}`);
    return { id, language: row.languageCode, media };
  };

  const answer = async (ctx: { publicBase: string }, id: string) => detailWithAbsoluteUrls(ctx.publicBase, await deps.library.read.detail(id));

  return [
    defineTool({
      name: 'library_set_audio',
      title: 'Set the audio of an asset',
      description:
        'Sets (or replaces) the audio of a word, syllable, sentence or grapheme sound, sent as base64. Name the asset by "id" or "key"; for a grapheme also give "soundId" (audio belongs to a sound). A phoneme has no audio. Types: audio/mpeg, audio/wav, audio/ogg, audio/webm; at most 5 MB decoded; the bytes must match the type. Returns the asset with its audio state and absolute audio URL.',
      inputSchema: assetRef({ soundId: soundId.optional(), mimeType: mimeType('audio'), dataBase64: dataBase64('audio') }),
      outputSchema: assetDetailSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
      requires: 'edit',
      handler: async (ctx, input) => {
        const { id, language, media } = await target(input, 'audio');
        await withBase64File(deps.mediaLimits, 'audio', input, (file) => media.set(ctx, { id, language }, input.soundId, file));
        ctx.touched([id]);
        return answer(ctx, id);
      },
    }),
    defineTool({
      name: 'library_remove_audio',
      title: 'Remove the audio of an asset',
      description:
        'Removes the audio file of a word, syllable, sentence or grapheme sound (for a grapheme give "soundId"). Nothing happens when there is no audio. This cannot be undone.',
      inputSchema: assetRef({ soundId: soundId.optional() }),
      outputSchema: z.object({ removed: z.literal(true) }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
      requires: 'edit',
      handler: async (ctx, input) => {
        const { id, language, media } = await target(input, 'audio');
        await media.remove(ctx, { id, language }, input.soundId);
        ctx.touched([id]);
        return { removed: true as const };
      },
    }),
  ];
}
