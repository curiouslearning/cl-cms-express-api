# Tasks: Game developer spec, served publicly and through MCP

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/developer-spec-contract.md](contracts/developer-spec-contract.md), [quickstart.md](quickstart.md)

**Fast mode (CLT-131, agreed by George)**: before each commit run `npm run typecheck`, `npx eslint <changed files>` and
the targeted tests named in the task, on the host with `DATA_SOURCE=mock`. The full suite, coverage and `test:db` run in
CI. Each commit body carries the "Gates (fast mode)" line.

Commit subjects: `<type>(game-developer-spec): <TaskID> <summary> (CLT-131)`, body `Spec: specs/038-game-developer-spec/tasks.md#<TaskID>`.

## Phase 1: Spec artifacts

- [X] T001 Spec, clarifications, plan, research, data model, contract, quickstart, checklist and tasks in
  `specs/038-game-developer-spec/` (`docs(...)` commit).

## Phase 2: The documents (US3, US4 · FR-001 to FR-007, FR-013)

- [X] T002 [US3] Write `docs/game-developer-spec/game-developer-spec.md` v2.0 and
  `docs/game-developer-spec/asset-requirements.md` v1.0 with the front matter of data-model.md: human orientation;
  runtime, offline rules, modules, media, per-child state, packaging, `cr_event` contract and checklists carried over
  from the parent-app documents; Manifest v2 upload, slugs, Publish, language apps, packs, language files, asset sets,
  requirements and MCP facts checked against this repository's code; a "To confirm" section; "Maintaining this spec"
  (owner, versioning, the definition-of-done rule); changelog. Docs only (`docs(...)` commit; no test runs the text
  yet). Gates: none beyond `git diff --check`.

## Phase 3: Loader (US4 · FR-002, FR-011)

- [X] T003 [US4] Scenarios first in `src/features/developer-spec/__tests__/developer-spec.service.feature` (the real
  folder loads both documents in catalogue order with their versions; each is below half the MCP result limit; a
  missing folder, a missing file, missing front matter, an unknown or missing key, a bad version or date and an id
  mismatch each fail naming the file), then `developer-spec.documents.ts`, `developer-spec.types.ts`,
  `developer-spec.validation.ts` and `index.ts` (`loadDeveloperSpec(dir)`, `DEVELOPER_SPEC_DIR`). Targeted tests:
  the feature's tests and the architecture test.

## Phase 4: Public REST (US2 · FR-008, FR-010, FR-012)

- [X] T004 [US2] Scenarios first in `developer-spec.api.feature` (index without credentials; a document as
  `text/markdown; charset=utf-8`, inline, `Cache-Control: no-cache`, ETag and 304 on `If-None-Match`, any origin;
  unknown id 404; malformed id 400; absolute URLs from `PUBLIC_API_BASE`; still served when MCP is disabled), then `developer-spec.routes.ts`,
  `developerSpecModule`, the public mount in `buildCms` (documents loaded once there), the two operations in
  `docs/openapi.yaml` and the `COPY` in the `Dockerfile`. Targeted tests: the feature's tests, the OpenAPI contract test
  and the architecture test.

## Phase 5: MCP tool (US1 · FR-009, FR-010, FR-014)

- [X] T005 [US1] Scenarios first in `developer-spec.mcp.feature` tagged `@tool:developer_spec_get` (listed for upload
  and edit tokens as read-only; no id → main spec with absolute URL equal to the REST index's; `asset-requirements`;
  the text equals the REST body; unknown id `NOT_FOUND` naming the valid ids; malformed id and extra keys
  `VALIDATION`), then `mcp/developer-spec.tools.ts`, the registration in `buildCms` and the catalogue entry in
  `docs/mcp-tools.md` (additive; the "MCP resources are CLT-131" line says what CLT-131 built). Targeted tests: the
  feature's tests and the MCP contract/catalogue tests.

## Phase 6: Pointers (US4 · FR-013)

- [X] T006 [US4] `README.md` gains a short "Game developer spec" paragraph (where it lives, the public URL, the tool,
  the definition-of-done rule); a service scenario asserts the README and `docs/mcp-tools.md` name
  `docs/game-developer-spec/`. Targeted tests: the feature's tests.

## Phase 7: Review

- [X] T007 Independent review (code-reviewer agent); each real finding becomes its own task below, one commit each.
  Verdict 2026-12-02: changes requested, no blocking finding. Code, security (no request-derived path), error mapping,
  caching, the image and the shared test files clean; the spec text matches `src/` on every claim checked, and no
  MUST / MUST NOT rule of the three parent-app documents was dropped. One should-fix and six nits; the browser check
  of `text/markdown` (nit 7) is left as a manual check for the PR.

## Phase 8: Review findings

- [X] T008 [Should fix] Section 11.4: the CMS does not check `urlTemplate` or `userType` at upload (a bad value hides
  every app of the engine at Publish, and only staff can fix it), and later uploads with an `upload` token MUST NOT
  send any engine setting, even unchanged (403). Docs only.
- [X] T009 [Nit 1] Section 7.5: the 1,024-byte limit is on the stored path `static/packs/<packId>/files/<path>`
  (about 968 bytes of ZIP path), not on the ZIP path itself. Docs only.
- [X] T010 [Nit 2] Section 11.6: a language pack needs the engine uploaded and the core slug reserved; the core ZIP
  must be there before Publish, not before the language upload. Docs only.
- [X] T011 [Nit 3] A scenario checks that each document's body version line and first changelog entry match its front
  matter, so a version bump cannot leave a stale copy. Targeted tests: the feature's tests.
- [ ] T012 [Nit 4] Dockerfile: copy the spec folder into the build stage after `npm run build`, so a spec edit no
  longer re-runs the Vite build. Targeted tests: the container scenarios.
- [ ] T013 [Nit 5] `src/server.ts`: a `DeveloperSpecLoadError` at start-up is one `start-up failed` log line and exit 1,
  like configuration and database failures, not a stack trace. Targeted tests: the container scenarios (static
  check of the server entry).
- [ ] T014 [Nit 6] Retitle the API scenario "A malformed id is 400 …": the safety comes from the catalogue design, not
  from what the scenario checks. Targeted tests: the feature's tests.

## Dependencies

T001 → T002 → T003 → T004 → T005 → T006 → T007 → T008 … T014 (independent of each other). T003 loads the real documents, so it follows T002; T004 and T005
both need the loader.
