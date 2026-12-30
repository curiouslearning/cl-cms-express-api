-- Down of 0049_review-assignments (Git Issue #62): who is asked to review what by when, and what they answered. Nothing
-- published names them, and the review states the answers set stay in library_reviews; the assignments, their progress,
-- skipped checks and the comments on those are lost.
-- guard: table review_assignment_checks
-- guard: table review_assignments
DROP TABLE "review_assignment_checks";--> statement-breakpoint
DROP TABLE "review_assignments";
