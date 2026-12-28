import { z } from 'zod';
import { defineTool, type RegisteredTool } from '@/features/mcp';
import { NotFoundError } from '@/shared/http/errors';
import { acceptedTypes, audioNote, type MediaKind } from '@/shared/http/media-types';
import type { AssetMediaAdapter, AssetTypeAdapter } from './asset-types/adapter';
import { assetDetailSchema, exactlyOne, ONE_OF_MESSAGE, refShape, type AssetRef } from './library.tool-schemas';
import { detailWithAbsoluteUrls, invalidField, resolveAssetId, withBase64File, type LibraryToolDeps } from './library.tool-support';

const soundId = z.uuid().describe('The sound that holds the audio: required for a grapheme (library_get_asset lists detail.sounds[].id), not allowed for other types.');
const dataBase64 = (kind: MediaKind) =>
  z.string().describe(`The ${kind} file, base64-encoded (standard alphabet, padded). At most 5 MB decoded; an empty file is refused.`);
const mimeType = (kind: MediaKind) => z.string().trim().min(1).max(100).describe(`The file's type: ${acceptedTypes(kind).split(', ').join(', ')}.`);

const note = audioNote.describe('What to say about the recording (who reads it, what changed): at most 500 characters. Not kept for a ui_text: leave it out.');

const assetRef = <S extends z.ZodRawShape>(shape: S) =>
  z.object({ ...refShape, ...shape }).strict().refine((value) => exactlyOne(value as AssetRef), { message: ONE_OF_MESSAGE });

/** `library_set_audio`, `library_remove_audio`, `library_set_image`, `library_remove_image`: media of the adapters that have it. */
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
        'Sets (or replaces) the audio of a word, syllable, sentence or grapheme sound, sent as base64. Name the asset by "id" or "key"; for a grapheme also give "soundId" (audio belongs to a sound). A phoneme has no audio. Types: audio/mpeg, audio/wav, audio/ogg, audio/webm; at most 5 MB decoded; the bytes must match the type. The file is a draft (Git Issue #83): apps are not served it until a person signed in to the CMS accepts it, and a newer draft of the same audio replaces it. An optional "note" says something about the recording for the reviewer and stays with it (not for a ui_text, whose recording is live at once and keeps no note: a note is refused). Returns the asset; its "mediaDrafts" lists the pending draft, while "audioState" and "audioUrl" still show the audio apps are served.',
      inputSchema: assetRef({ soundId: soundId.optional(), mimeType: mimeType('audio'), dataBase64: dataBase64('audio'), note: note.optional() }),
      outputSchema: assetDetailSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
      requires: 'edit',
      handler: async (ctx, input) => {
        const { id, language, media } = await target(input, 'audio');
        await withBase64File(deps.mediaLimits, 'audio', input, (file) => media.set(ctx, { id, language }, input.soundId, file, input.note));
        ctx.touched([id]);
        return answer(ctx, id);
      },
    }),
    defineTool({
      name: 'library_remove_audio',
      title: 'Remove the audio of an asset',
      description:
        'Removes the audio file of a word, syllable, sentence or grapheme sound (for a grapheme give "soundId"). Nothing happens when there is no audio. Audio the apps are served is removed only by a person signed in to the CMS: a token gets FORBIDDEN.',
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
    defineTool({
      name: 'library_set_image',
      title: 'Set the image of a grapheme',
      description:
        'Sets (or replaces) the image of a grapheme, sent as base64. Name the grapheme by "id" or "key". Only graphemes have images. Types: image/png, image/jpeg, image/webp; at most 5 MB decoded. The image is a draft (Git Issue #83): apps are not served it until a person signed in to the CMS accepts it. Returns the grapheme; its "mediaDrafts" lists the pending draft.',
      inputSchema: assetRef({ mimeType: mimeType('image'), dataBase64: dataBase64('image') }),
      outputSchema: assetDetailSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
      requires: 'edit',
      handler: async (ctx, input) => {
        const { id, language, media } = await target(input, 'image');
        await withBase64File(deps.mediaLimits, 'image', input, (file) => media.set(ctx, { id, language }, undefined, file));
        ctx.touched([id]);
        return answer(ctx, id);
      },
    }),
    defineTool({
      name: 'library_remove_image',
      title: 'Remove the image of a grapheme',
      description: 'Removes the image of a grapheme named by "id" or "key". Nothing happens when there is no image. An image the apps are served is removed only by a person signed in to the CMS: a token gets FORBIDDEN.',
      inputSchema: assetRef({}),
      outputSchema: z.object({ removed: z.literal(true) }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
      requires: 'edit',
      handler: async (ctx, input) => {
        const { id, language, media } = await target(input, 'image');
        await media.remove(ctx, { id, language }, undefined);
        ctx.touched([id]);
        return { removed: true as const };
      },
    }),
  ];
}
