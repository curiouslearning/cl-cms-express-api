# Requirements checklist: Language library

- [x] Every CLT-121 acceptance criterion maps to a spec requirement or is listed out of scope: syllable/sentence model
  (FR-001, FR-012), per-language keying (FR-001, FR-003), library UI supported by the API (FR-007 to FR-011; the UI is
  a separate frontend spec), used by (FR-009, FR-010), snapshot id (FR-016, FR-017), openapi (FR-019).
- [x] Decisions D1-D7 recorded in research.md; ticket dependency on CLT-122 noted in spec Assumptions.
- [x] User stories are prioritised and independently testable; acceptance scenarios are Given/When/Then.
- [x] No `[NEEDS CLARIFICATION]` markers: open product questions Q2, Q4-Q6, Q8-Q9 carry a recommended default in research.md.
- [x] Phonics routes backward compatible (FR-006); migrations expand-only with downs (FR-020).
- [x] Success criteria are measurable and technology-agnostic where possible.
- [x] Review decisions RD1-RD5 applied (transactional registry, snapshot rules, composition dropped, frontend contract G1-G9).
- [x] Implementation (tasks T001-T016): every task is one commit with its scenarios; the contract test lists every
  library, syllable, sentence and snapshot operation; the registry invariant holds after the seed
  (`src/shared/db/__tests__/registry.db.feature`).
