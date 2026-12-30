# Implementation Plan: Play a game with the language's library as it is now

**Branch**: `57-library-preview` | **Date**: 2026-12-31 | **Spec**: [spec.md](spec.md) | **Issue**: #57

## Summary

`previews` gains a second way to create a preview: from a language's app instead of an uploaded pack. It layers the packs
of the app list with the code of today's previews and adds one computed file, the game's document resolved at each read.

## Technical Context

TypeScript 5 (strict), Node 22, Express 5, Zod, Drizzle on PostgreSQL 16, Jest + jest-cucumber. No new dependency, no
migration (spec D6).

## Constitution Check

- I: `previews` reaches `apps` and `language-apps` through ports wired in `src/app.ts`. Pass.
- II: the row type stays inferred; `channel` widens to `Channel | 'draft'` in TypeScript only. Pass.
- III: rules in service scenarios with fakes, wiring over HTTP, the stored value in the repository contract. Pass.
- IV: params and body parsed with Zod; the session guard on the route. Pass.
- V: a new operation in `docs/openapi.yaml`; nothing existing changes shape. Pass.
- VII: no new table, cache or job; the document is computed at read. Pass.

## Design

- `apps.service.ts`: `playableContents(engineSlug, langCode)` (the linked app's documents with a served version) and
  `currentDocument(contentId)` (the served version's authoring data through `resolveReferences`, empty base). Read only.
- `previews.service.ts`: `createDraft({ langCode, appKey, contentId })` and `draftDocument(token)`; `open` says whether
  the preview is a draft.
- `previews.routes.ts`: `createDraftPreviewsRouter`, mounted at `/api/languages` (signed-in); the public router answers
  `cms-draft/content.json` of a draft and puts the storage stand-in in its entry page.
- `previews.html.ts`: `withStorageStandIn`.
- `src/app.ts`: the ports and the mount.

## Validation

`npx jest` on `previews`, `apps`, the contract, architecture, audit coverage and document tests; `npm run test:db` once,
as a `*.schema.ts` file changes; one run of a Feed The Monster build in a headless browser.

## Complexity Tracking

None.
