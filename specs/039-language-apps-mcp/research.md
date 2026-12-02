# Research: Language app list MCP tools

## R1. Reuse the overrides service, not the routes

**Decision**: `languageAppsTools(deps)` builds `createLanguageAppOverridesService(deps)` from the same
`LanguageAppOverridesDeps` the router gets (`repository`, `builder`, `languageExists`, `now`); `buildCms` builds that
object once and hands it to both. **Why**: AC1 (no duplicate logic); the registry rule "tools call the service layer,
never a REST route". **Rejected**: calling the router through supertest-like plumbing (the core forbids it).

## R2. Inputs from REST's schemas

**Decision**: `language` is `languageCodeParamsSchema.shape.code` (the languages feature's public code schema: trimmed,
lower case); `appKey` is `appKeySchema`; `state`, `title` and `appKeys` are the fields of `setAppStateSchema`,
`setAppTitleSchema` and `setAppOrderSchema`, combined into strict objects. **Why**: AC7, the same issue messages as
REST. The tool's refusal of an input says "The input does not match the tool schema" with the Zod issues in `details`
(the registry's fixed form); the per-issue messages are REST's. A service refusal (the order check, `NOT_FOUND`)
carries REST's message and details unchanged.

## R3. Output

**Decision**: one Zod schema for `LanguageAppList` (spec 029), every field described; `problems` is an open union
(`{ code }` plus any other fields) because the type says later tickets add codes, and a closed schema would turn a new
code into `INTERNAL`. Titles end with `TYPED_TEXT`. Writes return the list after the change; reset too (REST answers
204). **Why**: the registry strips undeclared fields and refuses a mismatch, so the schema must be complete for "the
same as GET".

## R4. The write log names the app key

**Decision**: the registry's `TouchedField` accepts `<x>Key` besides `<x>Id`, `<x>Code`, `<x>Slug`; the writes call
`ctx.touched([language], 'languageCode')` and `ctx.touched(keys, 'appKey')` before the service call. **Why**: AC10
names the app key, and `appId` already means a schema app in the log (CLT-158). The change widens one pattern; existing
names keep working, so it stays additive for the parallel CLT-131 session. The test support's subject check widens the
same way.

## R5. Annotations

| Tool | requires | readOnly | destructive | idempotent |
|---|---|---|---|---|
| `language_apps_list` | read | true | false | true |
| `language_apps_set_state` | edit | false | false | true |
| `language_apps_set_title` | edit | false | false | true |
| `language_apps_set_order` | edit | false | false | true |
| `language_apps_reset` | edit | false | true | true |

`removed` is reversible (set `on` again), so set_state is not destructive. Reset throws away the saved title, state
and order: destructive (AC6). Repeating any of them with the same input leaves the same stored state.

## R6. The live-version guard

The language-apps folder is guarded: no source may read `.status` or compare `.version`s. The tools read neither (the
list comes from the builder); the output schema only declares a `version` field.
