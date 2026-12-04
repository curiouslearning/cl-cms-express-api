# Quickstart: Language app list MCP tools

1. Run the API (`npm run dev`, `DATA_SOURCE=mock`) and create an `edit` MCP token as an editor (`POST /api/mcp-tokens`).
2. Connect a client (`docs/mcp-tools.md`, "Connect a client").
3. Ask: "Which apps does English show?" → `language_apps_list { "language": "en" }`.
4. "Hide the cat book in English" → `language_apps_set_state { "language": "en", "appKey": "crwp:the-cat", "state": "off" }`.
5. "Put the cat book first" → `language_apps_set_order { "language": "en", "appKeys": ["crwp:the-cat", "ftm"] }`.
6. "Give FTM its default title back" → `language_apps_set_title { "language": "en", "appKey": "ftm", "title": null }`.
7. "Undo everything on FTM" → `language_apps_reset { "language": "en", "appKey": "ftm" }`.
8. Nothing reaches devices until an editor publishes the language in the CMS.

Tests: `npx jest src/features/language-apps src/features/mcp`.
