import { createHash } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { EDITOR_ROLES, requireRole } from '@/shared/auth/auth';
import { BadRequestError } from '@/shared/http/errors';
import { publicBaseOf } from '@/shared/http/public-base';
import { parseMultipart, type UploadedFile } from '@/shared/http/multipart';
import type { StoredObject } from '@/shared/storage/object-store';
import type { PhonicsMedia } from './phonics.media';
import type { PhonicsService } from './phonics.service';
import {
  createGraphemeSchema,
  createPhonemeSchema,
  createSoundSchema,
  createWordSchema,
  idParamsSchema,
  languageQuerySchema,
  publicGraphemeImageParamsSchema,
  publicSoundAudioParamsSchema,
  publicWordAudioParamsSchema,
  soundParamsSchema,
  updateGraphemeSchema,
  updatePhonemeSchema,
  updateSoundSchema,
  updateWordSchema,
} from './phonics.validation';

export interface MediaLimits {
  /** Bytes per file (default 5 MB). */
  media: number;
  /** Where uploads stream to before they are stored (default: the OS temp directory). */
  tempRoot?: string | undefined;
}

/** Reads the multipart body's single `file` part, hands it to `use`, and always removes the temporary file. */
async function withFile<T>(req: Request, limits: MediaLimits, use: (file: UploadedFile) => Promise<T>): Promise<T> {
  const parsed = await parseMultipart(req, {
    files: { file: limits.media },
    ...(limits.tempRoot ? { tempRoot: limits.tempRoot } : {}),
  });
  try {
    const file = parsed.files['file'];
    if (!file) throw new BadRequestError('Attach the file as the multipart field "file"');
    return await use(file);
  } finally {
    await parsed.cleanup();
  }
}

/** A Buffer view of the stored bytes (no copy). */
const asBuffer = (bytes: Uint8Array): Buffer => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** Files are only for signed-in users and change in place, so browsers revalidate every time. */
function sendFile(res: Response, file: StoredObject): void {
  res.setHeader('Cache-Control', 'private, no-cache');
  res.type(file.contentType).send(asBuffer(file.bytes));
}

/** Mounted at /api/phonemes. */
export function createPhonemesRouter(service: PhonicsService): Router {
  const router = Router();
  const editorOnly = requireRole(EDITOR_ROLES);

  router.get('/', async (req, res) => {
    res.json(await service.listPhonemes(languageQuerySchema.parse(req.query).language));
  });

  router.post('/', editorOnly, async (req, res) => {
    const created = await service.createPhoneme(createPhonemeSchema.parse(req.body));
    res.status(201).location(`${req.baseUrl}/${created.id}`).json(created);
  });

  router.patch('/:id', editorOnly, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    res.json(await service.updatePhoneme(id, updatePhonemeSchema.parse(req.body)));
  });

  router.delete('/:id', editorOnly, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    await service.deletePhoneme(id);
    res.status(204).end();
  });

  return router;
}

/** Mounted at /api/graphemes: graphemes, their image, their sounds and the sounds' audio. */
export function createGraphemesRouter(
  service: PhonicsService,
  media: PhonicsMedia,
  limits: MediaLimits,
  publicApiBase?: string,
): Router {
  const router = Router();
  const base = (req: Request): string => publicBaseOf(req, publicApiBase);
  const editorOnly = requireRole(EDITOR_ROLES);

  router.get('/', async (req, res) => {
    res.json(await service.listGraphemes(languageQuerySchema.parse(req.query).language, base(req)));
  });

  router.post('/', editorOnly, async (req, res) => {
    const created = await service.createGrapheme(createGraphemeSchema.parse(req.body), base(req));
    res.status(201).location(`${req.baseUrl}/${created.id}`).json(created);
  });

  router.get('/:id', async (req, res) => {
    res.json(await service.getGrapheme(idParamsSchema.parse(req.params).id, base(req)));
  });

  router.patch('/:id', editorOnly, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    res.json(await service.updateGrapheme(id, updateGraphemeSchema.parse(req.body), base(req)));
  });

  router.delete('/:id', editorOnly, async (req, res) => {
    await media.deleteGrapheme(idParamsSchema.parse(req.params).id);
    res.status(204).end();
  });

  router.put('/:id/image', editorOnly, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    res.json(await withFile(req, limits, (file) => media.putGraphemeImage(id, file, base(req))));
  });

  router.get('/:id/image', async (req, res) => {
    sendFile(res, await media.graphemeImage(idParamsSchema.parse(req.params).id));
  });

  router.get('/:id/usages', async (req, res) => {
    res.json(await service.graphemeUsages(idParamsSchema.parse(req.params).id));
  });

  router.get('/:id/sounds/:soundId/usages', async (req, res) => {
    const { id, soundId } = soundParamsSchema.parse(req.params);
    res.json(await service.soundUsages(id, soundId));
  });

  router.delete('/:id/image', editorOnly, async (req, res) => {
    await media.deleteGraphemeImage(idParamsSchema.parse(req.params).id);
    res.status(204).end();
  });

  router.post('/:id/sounds', editorOnly, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const created = await service.addSound(id, createSoundSchema.parse(req.body), base(req));
    res.status(201).location(`${req.baseUrl}/${id}/sounds/${created.id}`).json(created);
  });

  router.patch('/:id/sounds/:soundId', editorOnly, async (req, res) => {
    const { id, soundId } = soundParamsSchema.parse(req.params);
    res.json(await service.updateSound(id, soundId, updateSoundSchema.parse(req.body), base(req)));
  });

  router.delete('/:id/sounds/:soundId', editorOnly, async (req, res) => {
    const { id, soundId } = soundParamsSchema.parse(req.params);
    await media.deleteSound(id, soundId);
    res.status(204).end();
  });

  router.put('/:id/sounds/:soundId/audio', editorOnly, async (req, res) => {
    const { id, soundId } = soundParamsSchema.parse(req.params);
    res.json(await withFile(req, limits, (file) => media.putSoundAudio(id, soundId, file, base(req))));
  });

  router.get('/:id/sounds/:soundId/audio', async (req, res) => {
    const { id, soundId } = soundParamsSchema.parse(req.params);
    sendFile(res, await media.soundAudio(id, soundId));
  });

  router.delete('/:id/sounds/:soundId/audio', editorOnly, async (req, res) => {
    const { id, soundId } = soundParamsSchema.parse(req.params);
    await media.deleteSoundAudio(id, soundId);
    res.status(204).end();
  });

  return router;
}

/** Mounted at /api/words: words and their audio. */
export function createWordsRouter(
  service: PhonicsService,
  media: PhonicsMedia,
  limits: MediaLimits,
  publicApiBase?: string,
): Router {
  const router = Router();
  const base = (req: Request): string => publicBaseOf(req, publicApiBase);
  const editorOnly = requireRole(EDITOR_ROLES);

  router.get('/', async (req, res) => {
    res.json(await service.listWords(languageQuerySchema.parse(req.query).language, base(req)));
  });

  router.post('/', editorOnly, async (req, res) => {
    const created = await service.createWord(createWordSchema.parse(req.body), base(req));
    res.status(201).location(`${req.baseUrl}/${created.id}`).json(created);
  });

  router.get('/:id', async (req, res) => {
    res.json(await service.getWord(idParamsSchema.parse(req.params).id, base(req)));
  });

  router.patch('/:id', editorOnly, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    res.json(await service.updateWord(id, updateWordSchema.parse(req.body), base(req)));
  });

  router.delete('/:id', editorOnly, async (req, res) => {
    await media.deleteWord(idParamsSchema.parse(req.params).id);
    res.status(204).end();
  });

  router.get('/:id/usages', async (req, res) => {
    res.json(await service.wordUsages(idParamsSchema.parse(req.params).id));
  });

  router.put('/:id/audio', editorOnly, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    res.json(await withFile(req, limits, (file) => media.putWordAudio(id, file, base(req))));
  });

  router.get('/:id/audio', async (req, res) => {
    sendFile(res, await media.wordAudio(idParamsSchema.parse(req.params).id));
  });

  router.delete('/:id/audio', editorOnly, async (req, res) => {
    await media.deleteWordAudio(idParamsSchema.parse(req.params).id);
    res.status(204).end();
  });

  return router;
}

/**
 * A strong ETag from the bytes, so it is the same for every object-store driver and changes with the file. Express's
 * `send` keeps it and answers 304 when `If-None-Match` matches (research R1).
 */
function sendPublicFile(res: Response, file: StoredObject): void {
  res.setHeader('ETag', `"${createHash('sha256').update(file.bytes).digest('base64url')}"`);
  res.type(file.contentType).send(asBuffer(file.bytes));
}

/**
 * Mounted at PUBLIC_GRAPHEME_AUDIO_PATH: no credential, readable from any origin, `Cache-Control: no-cache` (both set by
 * the mount, so preflights and 429s carry them too). Anyone with the link can fetch the audio (accepted MVP risk; ids
 * are random UUIDs).
 */
export function createPublicGraphemeAudioRouter(media: PhonicsMedia): Router {
  const router = Router();
  router.get('/:graphemeId/sounds/:soundId/audio', async (req, res) => {
    const { graphemeId, soundId } = publicSoundAudioParamsSchema.parse(req.params);
    sendPublicFile(res, await media.soundAudio(graphemeId, soundId));
  });
  // Spec 017 (contract §6.4): the image of a grapheme picked into a content, the same way.
  router.get('/:graphemeId/image', async (req, res) => {
    sendPublicFile(res, await media.graphemeImage(publicGraphemeImageParamsSchema.parse(req.params).graphemeId));
  });
  return router;
}

/** Mounted at PUBLIC_WORD_AUDIO_PATH: like the grapheme sound audio, for a word. */
export function createPublicWordAudioRouter(media: PhonicsMedia): Router {
  const router = Router();
  router.get('/:wordId/audio', async (req, res) => {
    sendPublicFile(res, await media.wordAudio(publicWordAudioParamsSchema.parse(req.params).wordId));
  });
  return router;
}
