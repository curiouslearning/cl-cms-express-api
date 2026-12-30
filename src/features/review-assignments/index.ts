// Review assignments (Git Issue #62, R-65): a range of a language's assets one person reviews item by item by a date.
import type { Router } from 'express';
import { createAssignmentLibrary, type AssignmentLibraryDeps } from './review-assignments.library';
import { createReviewAssignmentsRouter } from './review-assignments.routes';
import { createReviewAssignmentsService, type ReviewAssignmentsDeps, type ReviewAssignmentsService } from './review-assignments.service';

export { reviewAssignmentsTools } from './mcp/review-assignments.tools';
export { reviewAssignmentChecksTable, reviewAssignmentsTable } from './review-assignments.schema';
export type { ReviewAssignmentsRepository } from './review-assignments.repository';
export { createMockReviewAssignmentsRepository } from './review-assignments.repository.mock';
export { createPostgresReviewAssignmentsRepository, deleteReviewAssignmentsOfLanguage } from './review-assignments.repository.postgres';

export interface ReviewAssignmentsModule {
  /** Mounted at /api/review-assignments. */
  router: Router;
  /** The service layer, for the MCP tools. */
  service: ReviewAssignmentsService;
}

/** Composition root for the review assignments feature. */
export function reviewAssignmentsModule({ library, ...deps }: Omit<ReviewAssignmentsDeps, 'library'> & { library: AssignmentLibraryDeps }): ReviewAssignmentsModule {
  const service = createReviewAssignmentsService({ ...deps, library: createAssignmentLibrary(library) });
  return { router: createReviewAssignmentsRouter(service), service };
}
