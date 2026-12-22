# Implementation Plan: AI pre-fill lands as a draft (API)

**Branch**: `120-ai-prefill-draft` | **Date**: 2026-12-21 | **Spec**: [spec.md](spec.md) | **Issue**: #120

## Summary

A document written with a bearer credential (MCP or REST token) is stored as a pending draft in its own table,
`app_content_drafts`: checked like any save, never a version, never live, never served, never the mirror, no reference
rows. Two session-only editor routes accept a pending draft (a new live version from it, `source: "accepted"`) or
discard it. A token's create stores a proposed document (drafts only, no content row). Views list the pending drafts;
MCP tools say their writes are drafts and can read them back. Reworked on 21 Dec 2026 after review: the first build
stored drafts as rows of `app_content_versions` (a `draft_status` column), which the previous image would have served.

## Technical Context

TypeScript 5 (strict), Node 22, Express 5, Zod, Drizzle on PostgreSQL 16, Jest + jest-cucumber. Storage: a new
`app_content_drafts` table. No new dependency.

## Constitution Check

- I (feature-driven): everything lives in `src/features/apps`; the credential comes from `@/shared/auth/auth` (the
  shared `CurrentUser`), no other feature is touched. Pass.
- III (tests first): each task writes its scenarios first and sees them fail. Rules are tested once at the lowest
  layer: storage in the repository contract, the draft rules in a service feature with the mock repository, the
  wiring (routes, access, roles, one per error type) in API scenarios, the tools by one scenario each. Pass.
- IV: Zod for the new params and the `draft` query; errors as `AppError` subclasses (`ForbiddenError`,
  `ConflictError`, existing 422s); no new error code. Pass.
- V: one migration, expand only (a new table), with its guarded down. Pass.
- VII: no new abstraction; the service takes the caller (`email`, `credential`) it already has at both call sites.
  Pass.

## Design

### Data (`apps.schema.ts`, migration `0041_content-drafts`)

`app_content_drafts`: `id`, `content_id`, `app_id`, `schema_id`, `schema_version`, `data`, `has_references`, `source`
(`editor` | `re-resolve`), `based_on_version_id?`, `name?` and `lang_code?` (a proposed document), `status`
(`pending` | `superseded` | `discarded` | `accepted`), `created_at`, `created_by`, `reviewed_by?`, `reviewed_at?`,
`seq`. Unique partial index `app_content_drafts_one_pending` on (`content_id`, `schema_id`) where `status = 'pending'`;
indexes on (`content_id`, `seq`) and `app_id`. No foreign keys. `app_content_versions` gets no column. Down: drop the
table, guarded. Content copy leaves it behind (`LEFT_BEHIND`).

### Repository (`apps.repository.ts`, `.mock.ts`, `.postgres.ts`)

- Every read of versions is unchanged: drafts are in another table.
- `insertDraft(draft)`: a draft of an existing content (content row locked), or of a proposed document (`name` set:
  the app and language exist, no content has that id or that name in that language); an earlier pending draft of the
  same (content, schema version) becomes `superseded` first. → the draft | `not-found` | `no-app` | `no-language` |
  `taken`.
- `findDraft`, `listDrafts(contentIds)` (every status, newest first), `listProposals(appId, langCode?)` (pending drafts
  of documents with no content row), `deleteProposal(contentId)`.
- `acceptDraft(contentId, draftId, version, references, patch, review, newContent?)`: in one write, the draft must be
  pending, then `insertContentVersion`'s rules (or `insertContent`'s with `newContent`, for a proposed document), then
  the draft becomes `accepted`.
- `discardDraft(contentId, draftId, review)`: `pending` → `discarded`.
- `deleteContent(id)` also deletes the content's drafts.

### Service (`apps.service.ts`)

- Writers take the caller; `credential !== 'session'` → draft mode, never adoption:
  - create: a proposed document (`insertDraft` with `name`, `lang_code`); a legacy app → 403.
  - update with data: checks and resolution as today, then `insertDraft`; a rename is applied (keeping a previous
    release's edit detectable); a language change → 403; a legacy app with data → 403; a proposed document: a new
    draft of it.
  - resolve: a draft of the live version, or of the stored document when the content has no version or a previous
    release's edit.
  - delete: a proposed document only; a content row → 403.
- `acceptDraft`: find the draft (404; a version or a reviewed draft → 409), validate and resolve again (422), adopt
  the previous release's write first, `repository.acceptDraft`; a proposed document's row is created by it.
- Views: `drafts` (pending, one per revision), version summaries of drafts (`draftStatus`, `reviewedBy`,
  `reviewedAt`) merged into the history by time; `getContent(..., { draft: true })`; proposed documents as contents
  with `proposed: true` and `publicStatus: "missing-version"`.

### Routes and contract

- `POST /api/apps/:id/contents/:contentId/versions/:versionId/accept` and `/discard`: `requireSession()`,
  `requireRole(EDITOR_ROLES)`; 200 with the content (accept) or the version summary (discard).
- `GET /:id/contents/:contentId?draft=true`; `GET /:id/contents?proposed=true` adds the proposed documents.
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
drizzle/0041_content-drafts.sql, drizzle/down/0041_content-drafts.sql, drizzle/meta/*
docs/openapi.yaml, docs/mcp-tools.md, docs/specs/{PRD,DEVSPEC,TESTSPEC}.md, docs/specs/changes/120-*.md
```

## Complexity Tracking

None.
