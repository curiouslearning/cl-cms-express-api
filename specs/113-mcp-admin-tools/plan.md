# Implementation Plan: MCP admin tools: schema apps, schema versions and asset requirements

**Branch**: `113-mcp-admin-tools` | **Date**: 2026-12-16 | **Spec**: [spec.md](spec.md) | **Issue**: #113

## Summary

Add an `admin` level to the MCP permission matrix (an `edit` token whose owner's current role is `admin`) and eleven
tools on it: three for schema apps and four for schema versions in the apps feature's MCP folder, four for
requirements writes in the requirements feature's. Every tool calls the service its REST twin calls (`AppsService`,
`SchemaVersionsService`, `RequirementsService`), with the REST validation schemas reused for input. The token
resolver adds the owner's uncapped role (`ownerRole`) to the principal; the registry copies it into the tool context
and reads it only for `requires: admin`. REST is unchanged.

## Technical Context

**Language/Version**: TypeScript 5 (strict), Node.js 22, Express 5, Zod 4, MCP SDK (`src/features/mcp` registry)
**Primary Dependencies**: none new
**Storage**: none new; no migration
**Testing**: jest-cucumber: MCP scenarios through the registry of the wired app (`bindMcpFeature`, mock and Postgres),
the registry's service scenarios, the authorization matrix over every registered tool, the contract guard
**Target Platform**: the API (Cloud Run image), unchanged
**Project Type**: web service
**Performance Goals**: as REST (the tools call the same services)
**Constraints**: REST behaviour unchanged; inputs held to REST's limits (5 MB `/api/apps` body); every write logged
**Scale/Scope**: 11 tools, 56 → 67 registered

## Constitution Check

- I. Feature-driven: tools live in `apps/mcp/` and `requirements/mcp/`; the registry imports no feature; the owner's
  role comes from `mcp-tokens` through the principal resolver `buildCms` already wires. Pass.
- II. Types: input types from the REST Zod schemas (`.shape` fields); `Requires` widened; no `any`. Pass.
- III. Tests first: each task's scenarios written and seen red before its code; the authorization matrix is read from
  `registry.tools()`. Pass.
- IV. Validated boundaries: inputs parsed by the registry with the REST schemas; errors are the services' `AppError`s,
  422s mapped to `VALIDATION` as PIN P11 does. Pass.
- V. Persistence: no schema change. Pass.
- VI/VIII. One commit per task; fast mode per commit (the user asked for it); full gates (typecheck, lint,
  `test:coverage`, build, `test:db`) once at the end in containers. Pass.
- VII. Simplicity: no new dependency, no new abstraction beyond one `requires` value and one context field. Pass.

Post-design re-check: unchanged. Pass.

## Project Structure

### Documentation (this feature)

```text
specs/113-mcp-admin-tools/
├── spec.md, plan.md, research.md, data-model.md, quickstart.md, tasks.md
├── contracts/mcp-admin-tools.md
└── checklists/requirements.md
```

### Source Code

```text
src/features/mcp-tokens/mcp-tokens.principal.ts   # TokenPrincipal + ownerRole (owner's current role)
src/features/mcp/mcp.registry.ts                  # Requires + 'admin'; ToolContext.ownerRole; mayCall; unknown-name rule
src/features/mcp/__tests__/mcp.contract.ts        # catalogue parser accepts `admin`
src/features/mcp/__tests__/*.feature              # registry and authorization scenarios for the admin level
src/features/apps/mcp/apps.admin-tools.ts         # appsAdminTools({ apps, versions, maxDocumentBytes }): 7 tools
src/features/apps/mcp/apps.admin-tool-schemas.ts  # their inputs and outputs (REST schemas reused)
src/features/apps/__tests__/apps.admin.mcp.feature (+ .mcp.api.steps.ts)
src/features/requirements/mcp/requirements.write-tools.ts  # requirementsWriteTools(service): 4 tools
src/features/requirements/mcp/requirements.tool-schemas.ts # + their inputs and the version output
src/features/requirements/__tests__/requirements.write.mcp.feature (+ .mcp.api.steps.ts)
src/features/requirements/index.ts                # expose save, activate, dryRun, importFile to buildCms
src/app.ts                                        # register both modules after the read modules
test/support/mcp-steps.ts, mcp-token-fixture.ts, mcp-write-samples.ts  # admin level, REST parity steps, samples
docs/mcp-tools.md                                 # permission matrix, 11 entries
docs/specs/PRD.md, DEVSPEC.md, TESTSPEC.md        # last tasks
```

**Structure Decision**: tools beside the existing read tools of each feature, in their own files so the read modules'
deps do not grow; registered as separate modules in `buildCms`.

## Complexity Tracking

None.
