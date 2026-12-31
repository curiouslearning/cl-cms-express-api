# Implementation Plan: Remove the old publishing model, part 1

**Branch**: `45-remove-old-model` | **Date**: 2026-12-31 | **Spec**: [spec.md](spec.md) | **Issue**: #45

## Summary

Delete the two old features and the code that calls them, from the leaves inwards, so every commit is green: first the
guard that no migration appears, then the new number, then the leftover fields, the port, the two features and last the
promote and demote code.

## Technical Context

TypeScript 5 (strict), Node 22, Express 5, Zod, Drizzle on PostgreSQL 16, Jest + jest-cucumber. No new dependency, no
migration.

## Constitution Check

- I: `manifests` and `publishing` keep only their schema and `index.ts`. Pass.
- II: row types stay inferred from the schema. Pass.
- III: scenarios first; removed code takes its scenarios with it in the same commit. Pass.
- IV: `PATCH /api/users` stays strict, so the removed field is refused. Pass.
- V: expand/contract: this release stops writing, nothing is dropped, the previous image works on the same schema. Pass.
- VII: nothing added but one field. Pass.

## Who still reads what

Searched with `git grep` in both repositories, the copy plan, the seed, the published-file generation and start-up:

| Part of the old model | Still read by | In this part |
|---|---|---|
| `manifests`, `publishing_state` | the two old features, seed, start-up | the readers go, the definitions stay |
| `content_items.status` | superseded clean-up, previews, language counts and delete message | stays |
| `language_app_overrides` | `ensureLanguageManifests` at start-up, a new language's manifest | stays |
| the two old counts | web Languages table (until its half of this change), MCP clients | stay, next to `games` |
| `users.auto_add_manifest` | the users feature only | the column stays, the code goes |

The published files are made by `revisions`, `v2-format` and `language-apps`, which read none of it: their golden
scenarios are not edited here and must stay green.

## Validation

Fast mode per commit; `npm run test:db` in full once at the end (repositories and seeds are removed).

## Complexity Tracking

None.
