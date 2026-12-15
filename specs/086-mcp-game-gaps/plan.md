# Implementation Plan: MCP: what core data a game is missing for a language

**Branch**: `086-mcp-game-gaps` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md) | **Issue**: #86

## Summary

Add one read tool, `requirements_list_missing`, to the requirements feature's MCP module. It calls the requirements
service's `check(scope, language)` (R-27, unchanged), keeps the rules that are not `complete`, caps each rule's
failing items, sums the gaps per asset type, and adds the language's app entry for the game through an `appOf` port
that `src/app.ts` wires to the spec 029 language apps builder (the same closure the activity library uses).

## Technical Context

**Language/Version**: TypeScript 5 (strict), Node.js 22, Express 5, Zod 4, MCP SDK (`src/features/mcp` registry)
**Storage**: none new; reads the requirements repository, the library and the language apps through existing services
**Testing**: jest-cucumber: an API feature through the MCP endpoint (REST parity) and a service feature with fakes
**Constraints**: read-only; no new requirement id; no change to the asset-set rule (#72); minimal edits to shared files

## Constitution Check

- Spec-driven (I): spec, plan and tasks in this folder; living documents updated last, one commit each. Pass.
- Feature boundaries (II): the tool lives in `requirements/mcp/`; the app entry comes through a port, no import of
  `language-apps` from `requirements`. Pass.
- Tests first (III): scenarios written and seen red before the tool. Pass.
- Security (IV): `requires: read`; output has no emails (the app entry and the check carry none). Pass.
- Commits (VIII): one per task; fast mode at each commit; end-of-branch gate once. `test:db` not run here (no
  Postgres); stated in the pull request. Pass with that note.

## Project Structure

```
src/features/requirements/
  mcp/requirements.tools.ts           # + requirements_list_missing; requirementsTools(service, { appOf })
  mcp/requirements.gaps.ts            # pure: the check → the gaps (filter, cap, per-type sums)
  mcp/requirements.tool-schemas.ts    # + requirementsMissingInput / requirementsMissingOutput
  __tests__/requirements.mcp.feature  # + @tool:requirements_list_missing scenarios
  __tests__/requirements.gaps.service.feature / .steps.ts   # the pure mapping with fakes
src/app.ts                            # requirementsTools(requirements, { appOf }) (closure over languageApps)
test/support/mcp-steps.ts             # + one step: the gaps agree with the REST check
docs/mcp-tools.md                     # catalogue entry
docs/specs/DEVSPEC.md, PRD.md, TESTSPEC.md, docs/game-developer-spec/game-developer-spec.md (11.9)
```

## Complexity Tracking

None.
