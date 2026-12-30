// Revisions (spec 032, CLT-209): publish the v2 files to the content bucket and record each attempt as a revision.
import type { Router } from 'express';
import { createRevisionsRouter } from './revisions.routes';
import { createRevisionsService, type RevisionsServiceDeps } from './revisions.service';

/** Composition root of the feature: `POST /api/revisions` (publish) and `GET /api/revisions/live`. */
export function revisionsModule(deps: RevisionsServiceDeps): Router {
  return createRevisionsRouter(createRevisionsService(deps));
}

export type { RevisionHead, RevisionRecord, RevisionsRepository, StartResult } from './revisions.repository';
export { createMockRevisionsRepository } from './revisions.repository.mock';
export { createPostgresRevisionsRepository } from './revisions.repository.postgres';
export { revisionsTable } from './revisions.schema';
export { REVISION_STATES } from './revisions.types';
export type { RevisionState } from './revisions.types';
export { createV2SnapshotLoader } from './revisions.snapshot';
export type { V2SnapshotLoader, V2SnapshotLoaderDeps } from './revisions.snapshot';
export { createRevisionPackReferences, RECENT_REVISIONS } from './revisions.references';
export type { RevisionPackReferences } from './revisions.references';
export { createShippedVersionReader } from './revisions.provenance';
export type { ShippedLanguage, ShippedVersion } from './revisions.provenance';
export { createRevisionsService, STALE_AFTER_MS } from './revisions.service';
export type { GeneratedFile, Publisher, RevisionsService, RevisionsServiceDeps } from './revisions.service';
export type { LiveRevision, MissingFile, Revision, RunningRevision } from './revisions.types';
// Spec 085 (issue #85): the publish status read tool.
export { revisionsTools } from './mcp/revisions.tools';
export type { PersonRef, RevisionsToolsDeps } from './mcp/revisions.tools';
