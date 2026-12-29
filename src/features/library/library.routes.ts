import { Router } from 'express';
import { currentUser, EDITOR_ROLES, hasRole, requireRole, requireSession } from '@/shared/auth/auth';
import { sendFile } from '@/shared/http/media-types';
import { addStoredRecords } from '@/shared/http/stored';
import type { AudioVersionsService } from './library.audio-versions.service';
import type { MediaDraftsService } from './library.media-drafts.service';
import type { LibraryReadService } from './library.read.service';
import type { ReviewsService } from './library.reviews.service';
import type { SnapshotsService } from './library.snapshots.service';
import { createSnapshotSchema, draftParamsSchema, idParamsSchema, listQuerySchema, reviewPageSchema, reviewSchema, snapshotItemParamsSchema, snapshotListQuerySchema, summaryQuerySchema, versionParamsSchema } from './library.validation';

/** Mounted at /api/library: the unified read API (spec 019). Reads need a signed-in user, nothing more. */
export function createLibraryRouter(read: LibraryReadService, snapshots: SnapshotsService, mediaDrafts: MediaDraftsService, audioVersions: AudioVersionsService, reviews: ReviewsService): Router {
  const router = Router();
  const editorOnly = requireRole(EDITOR_ROLES);
  // Git Issue #83: accepting or discarding a token's picture or recording is a person's act (as #120's drafts), so a
  // bearer token is refused before the role.
  const sessionOnly = requireSession();

  // FR-006: any signed-in caller may see a pending draft's file, as the asset detail lists the draft to every role.
  router.get('/media-drafts/:draftId/file', async (req, res) => {
    sendFile(res, await mediaDrafts.file(draftParamsSchema.parse(req.params).draftId));
  });

  // The audit entry (#118) names the asset as well as the draft, so the asset's history shows who accepted or discarded.
  router.post('/media-drafts/:draftId/accept', sessionOnly, editorOnly, async (req, res) => {
    const draft = await mediaDrafts.accept(draftParamsSchema.parse(req.params).draftId, currentUser(req));
    addStoredRecords(res, [draft.assetId]);
    res.json(draft);
  });

  router.post('/media-drafts/:draftId/discard', sessionOnly, editorOnly, async (req, res) => {
    const draft = await mediaDrafts.discard(draftParamsSchema.parse(req.params).draftId, currentUser(req));
    addStoredRecords(res, [draft.assetId]);
    res.json(draft);
  });

  router.get('/summary', async (req, res) => {
    res.json(await read.summary(summaryQuerySchema.parse(req.query).language));
  });

  router.get('/assets', async (req, res) => {
    res.json(await read.list(listQuerySchema.parse(req.query)));
  });

  router.get('/assets/:id/usages', async (req, res) => {
    res.json(await read.usages(idParamsSchema.parse(req.params).id));
  });

  // Git Issue #39: every recording the asset ever served; who uploaded each is for editors, as a snapshot's author is.
  router.get('/assets/:id/audio-versions', async (req, res) => {
    res.json(await audioVersions.list(idParamsSchema.parse(req.params).id, hasRole(currentUser(req), EDITOR_ROLES)));
  });

  router.get('/audio-versions/:versionId/file', async (req, res) => {
    sendFile(res, await audioVersions.file(versionParamsSchema.parse(req.params).versionId));
  });

  // Git Issue #40: the review history and state of an asset and its recordings. What a token may set is the service's rule.
  router.get('/assets/:id/reviews', async (req, res) => {
    res.json(await reviews.list(idParamsSchema.parse(req.params).id, reviewPageSchema.parse(req.query), hasRole(currentUser(req), EDITOR_ROLES)));
  });

  router.post('/assets/:id/reviews', editorOnly, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    res.status(201).json(await reviews.add({ assetId: id }, reviewSchema.parse(req.body), currentUser(req)));
  });

  router.post('/audio-versions/:versionId/reviews', editorOnly, async (req, res) => {
    const { versionId } = versionParamsSchema.parse(req.params);
    const review = await reviews.add({ audioVersionId: versionId }, reviewSchema.parse(req.body), currentUser(req));
    // The audit entry (#118) names the asset as well as the version.
    addStoredRecords(res, [review.assetId]);
    res.status(201).json(review);
  });

  router.get('/assets/:id', async (req, res) => {
    res.json(await read.detail(idParamsSchema.parse(req.params).id));
  });

  // Snapshots (spec 019 section 3): `/snapshots/latest` is declared before `/snapshots/:id`. Ids are not UUIDs, so a
  // malformed one is simply a 404.
  router.post('/snapshots', editorOnly, async (req, res) => {
    const { languageCode } = createSnapshotSchema.parse(req.body);
    const { snapshot, created } = await snapshots.create(languageCode, currentUser(req).email);
    if (created) res.status(201).location(`${req.baseUrl}/snapshots/${snapshot.id}`);
    res.json({ ...snapshot, unchanged: !created });
  });

  router.get('/snapshots/latest', async (req, res) => {
    res.json(await snapshots.latest(summaryQuerySchema.parse(req.query).language, hasRole(currentUser(req), EDITOR_ROLES)));
  });

  // Git Issue #39: the recordings a snapshot pointed at, whatever happened to the asset since.
  router.get('/snapshots/:id/assets/:assetId/audio-versions', async (req, res) => {
    const { id, assetId } = snapshotItemParamsSchema.parse(req.params);
    res.json(await audioVersions.ofSnapshotItem(await snapshots.item(id, assetId), hasRole(currentUser(req), EDITOR_ROLES)));
  });

  router.get('/snapshots/:id', async (req, res) => {
    res.json(await snapshots.get(req.params.id, hasRole(currentUser(req), EDITOR_ROLES)));
  });

  router.get('/snapshots', async (req, res) => {
    const { language, limit, offset } = snapshotListQuerySchema.parse(req.query);
    res.json(await snapshots.list(language, limit, offset, hasRole(currentUser(req), EDITOR_ROLES)));
  });

  return router;
}
