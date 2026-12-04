# Specification Quality Checklist: user ids (spec 037-user-ids)

- [X] No implementation detail beyond what the ticket fixes (column names, the port's shape)
- [X] Every requirement is testable and has a scenario (tasks.md, AC traceability)
- [X] The ticket's open point (re-adding a removed email) is confirmed in Clarifications
- [X] Scope bounded: `*_by` columns, display names and foreign keys are CLT-183's
- [X] Expand/contract and the guarded down are specified (research R1–R4)
- [X] Edge cases: case of emails, concurrent remove/re-add, the previous image, rollback

## Analysis (speckit-analyze, 2026-12-02)

Cross-check of spec, plan, research, data model, contract and tasks:

- Every FR maps to a task (FR-001–004 T002; FR-005, FR-007, FR-008 T005; FR-006 T004/T005; FR-009–011 T004/T005;
  FR-012 T004/T005; FR-013 by omission; FR-014 T002/T003). No orphan task.
- Terminology consistent: "deactivated" (storage) and "removed" (API wording) name the same state; spec "Words used"
  says so.
- Constitution: no violation. No CRITICAL or HIGH finding. One LOW: research R4 accepts that the previous image ignores
  deactivation during an image rollback; documented in `docs/migrations.md` by T002.
