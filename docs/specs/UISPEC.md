# UISPEC — Curious Learning CMS (API)

**Status:** v0.2 (Git Issue #57) · **Last updated:** 2026-12-30
**Trace targets:** PRD v0.48 · DEVSPEC v0.66 · TESTSPEC v0.70

This document is the source of truth for what people see from the API repository itself. That is very little: the
staff screens are in the web app, and their UISPEC is `docs/specs/UISPEC.md` in `cl-cms-react-app`. This document
lists the few pages the API serves and points to the web UISPEC for everything else. Behaviour is in the DEVSPEC.

Written from reading the code at `934e6fe`; not checked by running the app.

---

## 1. Where the screens are specified

| Surface | Specified in |
|---|---|
| Staff web app (every screen, state and role) | `cl-cms-react-app`, `docs/specs/UISPEC.md` |
| REST API and MCP tools (no screens) | DEVSPEC, `docs/openapi.yaml`, `docs/mcp-tools.md` |
| Pages served by the API | Section 2 below |

## 2. Pages the API serves

The API has no screens of its own. Most routes return JSON; some return files (pictures, recordings, pack icons)
or Markdown. The surfaces below are the ones a person looks at directly. Their rules are in the DEVSPEC under the
feature named in the last column.

| Page | Requirement | What the person sees | DEVSPEC feature |
|---|---|---|---|
| Connector authorize page | R-39 | An HTML page shown when Claude connects through OAuth. The staff member pastes their MCP token to approve the connection. A request that cannot be completed gets an error page instead ("This connection request cannot be completed"). Both are served only when MCP is enabled (`MCP_ENABLED`); the HTML is in `src/features/mcp-oauth/mcp-oauth.page.ts`. | `mcp-oauth` |
| Pack preview | R-20 | A language pack's files, layered over its engine and book, served in a sandbox through a capability URL that lasts 30 minutes. The API adds no visible interface; it rewrites paths in the entry page and adds a script that passes console messages to the web app, which frames the preview. A draft preview (Git Issue #57) plays a language's game with the library as it is now, in the same way. | `previews` |
| Game developer spec | R-40 | A JSON index and the spec's Markdown documents, served publicly and through MCP. They are documents, with no interface. | `developer-spec` |

Wording, states and acceptance criteria for these pages are not written out in this draft. When one of them
changes, add its section here in the same pull request.

## 3. Rules that apply across surfaces

- Error messages shown to people by the web app come from the API's error envelope (R-41); the envelope is defined
  in the DEVSPEC, and how each screen shows it is in the web UISPEC.
- A change to a route's response that a screen shows must update the web UISPEC in the web repo's pull request.

## 4. Change log

- 2026-12-07 — george dzavashvili — First draft, describing the code on `main` at `934e6fe`.
- 2026-12-30 — George Dzavashvili — The pack preview row names the draft preview of Git Issue #57.
