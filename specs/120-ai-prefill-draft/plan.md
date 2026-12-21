# Implementation Plan: AI pre-fill lands as a draft (API)

**Branch**: `120-ai-prefill-draft` | **Date**: 2026-12-21 | **Spec**: [spec.md](spec.md) | **Issue**: #120

## Summary

Content versions gain a draft status. A write made with a bearer credential (MCP or REST token) stores its content
version as a pending draft: checked like any save, never live, never served, never the mirror, no reference rows.
Two session-only editor routes accept a pending draft (a new live version from it, `source: "accepted"`) or discard
it. Every "live" read in both repositories ignores drafts. Views list the pending drafts; MCP tools say their writes
are drafts and can read them back.

## Technical Context

TypeScript 5 (strict), Node 22, Express 5, Zod, Drizzle on PostgreSQL 16, Jest + jest-cucumber. Storage: the
existing `app_content_versions` table. No new dependency.

## Constitution Check

- I (feature-driven): everything lives in `src/features/apps`; the credential comes from `@/shared/auth/auth` (the
  shared `CurrentUser`), no other feature is touched. Pass.
- III (tests first): each task writes its scenarios first and sees them fail. Rules are tested once at the lowest
  layer: storage in the repository contract, the draft rules in a service feature with the mock repository, the
  wiring (routes, access, roles, one per error type) in API scenarios, the tools by one scenario each. Pass.
- IV: Zod for the new params and the `draft` query; errors as `AppError` subclasses (`ForbiddenError`,
  `ConflictError`, existing 422s); no new error code. Pass.
- V: one migration, expand only (three nullable columns), with its guarded down. Pass.
- VII: no new abstraction; the service takes the caller (`email`, `credential`) it already has at both call sites.
  Pass.

## Design

### Data (`apps.schema.ts`, migration `0040_content-version-drafts`)

`app_content_versions` gains `draft_status text` (null = a person's version; `pending` | `accepted` | `discarded` |
`superseded`), `reviewed_by text`, `reviewed_at timestamptz` (`instant`). Nullable, no default: the previous image
ignores them. Down: drop the three columns, each guarded (`-- guard: column app_content_versions.draft_status` …).

### Repository (`apps.repository.ts`, `.mock.ts`, `.postgres.ts`)

- "Live" means the newest **non-draft** version per (content, schema version). Every live read filters drafts: the
  mock's `liveOf` and `contentsWithVersion`; Postgres `storeVersion`'s served check, `liveSeqsFor`,
  `listSchemaVersions`' counts, `listContentVersions`, `findContentVersion`, `liveContentVersions`,
  `liveContentVersion`.
- `insertDraftContentVersion(contentId, version)`: content exists (locked); the version must carry
  `draftStatus: 'pending'`; marks any earlier pending draft of the same (content, schema version) `superseded`;
  inserts; touches neither the content row, the mirror nor the reference rows. → the version | `not-found`.
- `insertContent(row, first, { draft: true })`: the first version is stored as a pending draft (no references, the
  mirror = the draft's document, which the content row already holds).
- `acceptDraft(contentId, draftId, version, references, patch, review)`: in one write, the draft must be `pending`
  (else `not-pending`), then `insertContentVersion`'s rules, then the draft becomes `accepted` with `review`.
  → the content | `not-found` | `not-pending` | the write refusals.
- `discardDraft(contentId, draftId, review)`: `pending` → `discarded`. → the version | `not-found` | `not-pending`.
- `draftContentVersions(contentIds)`: every draft row of those contents (any status), newest first, without
  documents.
- `deleteContent(id, { keepLive: true })`: refused (`live`) when the content has a non-draft version.

### Service (`apps.service.ts`)

- Writers: `createContent`, `updateContent`, `resolveContent`, `deleteContent` take the caller
  `Pick<CurrentUser, 'email' | 'credential'>`. `credential !== 'session'` → draft mode:
  - create: checks as today, then `insertContent(row, first, { draft: true })`; a legacy app → 403.
  - update with data: checks and resolution as today (FR-002), then `insertDraftContentVersion`; the name patch (a
    rename) is applied as a rename; a language change → 403; a legacy app with data → 403.
  - resolve: the version stored is a pending draft.
  - delete: `deleteContent(id, { keepLive: true })`; `live` → 403.
- `acceptDraft(appId, contentId, versionId, by, base)`: find the version (404), must be a pending draft (409); the
  target is its schema version; validate and resolve again (422); adopt the previous release's write first, as any
  write; `repository.acceptDraft` with a version `source: 'accepted'`, `basedOnVersionId` = the draft.
- `discardDraft(appId, contentId, versionId, by)`.
- Views: `versioned` = live or any draft (so a draft-only content is `missing-version`, never `legacy`, and never
  adopted); `drafts` (pending, one per revision, by revision) on summaries and details; version summaries add
  `draftStatus`, `reviewedBy`, `reviewedAt`; `getContent(..., { draft: true })` shows the pending draft for the
  revision (404 without); the default shown version falls back to the newest pending draft when nothing is live.

### Routes and contract

- `POST /api/apps/:id/contents/:contentId/versions/:versionId/accept` and `/discard`: `requireSession()`,
  `requireRole(EDITOR_ROLES)`; 200 with the content (accept) or the version summary (discard).
- `GET /:id/contents/:contentId?draft=true`.
- OpenAPI: both operations (`cookieAuth`, `x-roles: [admin, user]`, 400 for the path parameters), the new fields
  (`drafts`, `draftStatus`, `reviewedBy`, `reviewedAt`, `source: accepted`), the `draft` query, 403 on the writes.

### MCP (`mcp/apps.tools.ts`, `apps.tool-schemas.ts`)

- The four write tools pass `ctx.user`; their descriptions say the write is a draft a person accepts in the CMS
  (replacing "served at once"). `app_contents_get` takes `draft`. `app_contents_update` with `path` reads the pending
  draft for the revision first, else the live version. Tool count unchanged (no accept tool).

### Where the audit log (#118) plugs in

`acceptDraft` and `discardDraft` in the service (one `record` call each, after the write), and the draft-mode writes
(who drafted). Not done here.

## Project Structure

```text
src/features/apps/
  apps.schema.ts, apps.repository.ts, apps.repository.mock.ts, apps.repository.postgres.ts
  apps.service.ts, apps.types.ts, apps.validation.ts, apps.routes.ts
  mcp/apps.tools.ts, mcp/apps.tool-schemas.ts
  __tests__/apps.repository.feature (+ contract), apps.drafts.service.feature (+ steps),
            apps.drafts.api.feature (+ steps), apps.write.mcp.feature
drizzle/0040_content-version-drafts.sql, drizzle/down/0040_content-version-drafts.sql, drizzle/meta/*
docs/openapi.yaml, docs/mcp-tools.md, docs/specs/{PRD,DEVSPEC,TESTSPEC}.md, docs/specs/changes/120-*.md
```

## Complexity Tracking

None.
