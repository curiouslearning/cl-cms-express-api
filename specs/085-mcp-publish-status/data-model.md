# Data model: MCP read-only publish status

No stored data changes. The tool's output (see [contracts/revisions_get_status.md](contracts/revisions_get_status.md)):

- **PersonRef** `{ userId: string, role: 'admin'|'user'|'contributor', active: boolean } | null`: the users row for a
  stored email (`startedBy`), null when there is none.
- **LiveStatus** `{ number, publishedAt (finishedAt, ISO), publishedBy: PersonRef, rollbackOf, summary }`.
- **RunningStatus** `{ number, startedAt, releasesAt, startedBy: PersonRef }`.
- **LanguageStatus** `{ langCode, live: { revision, appIds[] } | null, pending: LanguageChange | null }`, sorted by
  `langCode`.
- **Pending** `{ comparedTo, summary, anythingToPublish, problems[] }` from the preview (problems narrowed by language).

Rules: languages = the live revision's language files' codes ∪ the preview's changed codes; with `language`, only that
code (it must exist in the languages list).
