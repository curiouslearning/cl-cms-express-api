# Data model: v2 reading contract for the parent app team

No stored data. Two file kinds:

- **Developer spec document** `parent-app-contract`: catalogue entry `{ id: 'parent-app-contract', file:
  'parent-app-contract.md' }`; front matter `id`, `title`, `version` (1.0), `updated` (2026-12-11); body line
  `**Version 1.0 · 2026-12-11**`; changelog entry `- **1.0 — 2026-12-11**`.
- **Sample file**: `docs/game-developer-spec/parent-app-samples/<bucket path>`; JSON files pretty-printed (2 spaces,
  final newline), the pack file as written. Set: `static/v2/index.json`, `static/v2/languages/en.json`,
  `static/packs/<id>/manifest.json` for the engine, core and lang packs of `crwp:the-cat::en`, and the core pack's one
  file `static/packs/<coreId>/files/content/the-cat/book.json`.
