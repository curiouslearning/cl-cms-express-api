# Specification Quality Checklist: Session-only publish, promotion and demotion

**Purpose**: Validate specification completeness before planning
**Created**: 2026-11-11
**Feature**: [spec.md](../spec.md)

- [x] No implementation details beyond the guard the ticket names
- [x] Requirements are testable and unambiguous
- [x] Success criteria are measurable
- [x] Acceptance scenarios cover allowed and refused callers
- [x] Edge cases identified (contributor, upload token, anonymous, token plus cookie)
- [x] Scope bounded (three routes; rebuild and reads unchanged)
- [x] No [NEEDS CLARIFICATION] markers remain

## Clarify / analyze notes

- Clarify: no open questions; CLT-182 settles routes, guard order and the error (the existing `requireSession()` answer).
- Analyze: every FR maps to a task (FR-001/004/005 → T002, FR-002/003/004 → T003, FR-006 → T001 plus the openapi edits
  in T002/T003); no CRITICAL findings. T001 must land before T002/T003 or the contract test cannot accept `cookieAuth` on
  a `signed-in` mount.
