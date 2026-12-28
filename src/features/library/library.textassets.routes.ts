import { Router, type Response } from 'express';
import type { ZodType } from 'zod';
import { currentUser, EDITOR_ROLES, requireRole } from '@/shared/auth/auth';
import { noteIn, sendFile, sendPublicFile, withFile, type MediaLimits } from '@/shared/http/media-types';
import type { TextAssetMedia } from './library.media';
import type { TextAssetService } from './library.service';
import { idParamsSchema, languageQuerySchema } from './library.validation';

/** A token's recording is a media draft (Git Issue #83): 202 with the draft; a person's write answers the asset. */
const sendWritten = (res: Response, written: unknown): void => {
  if (typeof written === 'object' && written !== null && 'draft' in written) res.status(202).json(written.draft);
  else res.json(written);
};

/** Audio and the delete that also removes the audio file: absent while a kind has no audio yet. */
export interface TextAssetAudio<V, R> {
  media: TextAssetMedia<V, R>;
  limits: MediaLimits;
}

export interface TextAssetRouterDeps<V, C, U, R> {
  service: TextAssetService<V, C, U, R>;
  createSchema: ZodType<C>;
  updateSchema: ZodType<U>;
  audio?: TextAssetAudio<V, R>;
  /** Where the asset is used (the apps feature's references): every kind lists its usages. */
  usages: (id: string) => Promise<unknown[]>;
  /** A kind's own routes, declared first (UI text: its import). */
  before?: (router: Router) => void;
}

/** Mounted at /api/syllables, /api/sentences and /api/ui-texts: reads need a signed-in user, writes an editor. */
export function createTextAssetRouter<V, C, U, R>({ service, createSchema, updateSchema, audio, usages, before }: TextAssetRouterDeps<V, C, U, R>): Router {
  const router = Router();
  const editorOnly = requireRole(EDITOR_ROLES);
  before?.(router);

  router.get('/', async (req, res) => {
    res.json(await service.list(languageQuerySchema.parse(req.query).language));
  });

  router.post('/', editorOnly, async (req, res) => {
    const created = await service.create(createSchema.parse(req.body));
    res.status(201).location(`${req.baseUrl}/${(created as { id: string }).id}`).json(created);
  });

  router.get('/:id', async (req, res) => {
    res.json(await service.get(idParamsSchema.parse(req.params).id));
  });

  router.patch('/:id', editorOnly, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    res.json(await service.update(id, updateSchema.parse(req.body)));
  });

  router.delete('/:id', editorOnly, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    if (audio) await audio.media.deleteAsset(id, currentUser(req));
    else await service.delete(id);
    res.status(204).end();
  });

  router.get('/:id/usages', async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    await service.get(id);
    res.json(await usages(id));
  });

  if (audio) {
    const { media, limits } = audio;

    router.put('/:id/audio', editorOnly, async (req, res) => {
      const { id } = idParamsSchema.parse(req.params);
      sendWritten(res, await withFile(req, limits, (file, fields) => media.putAudio(id, file, currentUser(req), noteIn(fields))));
    });

    router.get('/:id/audio', async (req, res) => {
      sendFile(res, await media.audio(idParamsSchema.parse(req.params).id));
    });

    router.delete('/:id/audio', editorOnly, async (req, res) => {
      await media.deleteAudio(idParamsSchema.parse(req.params).id, currentUser(req));
      res.status(204).end();
    });
  }

  return router;
}

/**
 * Mounted at PUBLIC_SYLLABLE_AUDIO_PATH and PUBLIC_SENTENCE_AUDIO_PATH (Git Issue #114): a recording for games, with no
 * credential, readable from any origin and revalidated on every read (the mount sets both), as a word's. Anyone with
 * the link can fetch it (the accepted MVP risk of the word route; ids are random UUIDs).
 */
export function createPublicTextAssetAudioRouter<V, R>(media: TextAssetMedia<V, R>): Router {
  const router = Router();
  router.get('/:id/audio', async (req, res) => {
    sendPublicFile(res, await media.audio(idParamsSchema.parse(req.params).id));
  });
  return router;
}
