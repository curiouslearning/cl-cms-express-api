# Data model: MCP read-only publish status

No stored data changes. The tool's output (see [contracts/revisions_get_status.md](contracts/revisions_get_status.md)):

- **PersonRef** `{ userId: string, role: 'admin'|'user'|'contributor', active: boolean } | null`: the users row for a
  stored email (`startedBy`), null when there is none.
- **LiveStatus** `{ number, startedAt, finishedAt (when it was published, ISO), publishedBy: PersonRef, rollbackOf,
  summary, warnings }`.
- **RunningStatus** `{ number, startedAt, releasesAt, startedBy: PersonRef }`.
- **LanguageStatus** `{ langCode, live: { revision, appIds[] } | null, pendingChange: 'added'|'dropped'|'changed' | null }`, sorted by
  `langCode`.
- **Pending** `{ comparedTo, summary, anythingToPublish, changes[], problems[] }` from the preview (changes and problems
  narrowed by language).

Rules: languages = the live revision's language files' codes ∪ the preview's changed codes; with `language`, only that
code (it must be in the languages list, live, or in the pending changes).
