# Quickstart: Language library

0. **Existing databases must be reset and re-seeded.** There is no backfill: registry rows are written in the same
   transaction as each asset, and the seed registers rows the same way. Locally: `npm run db:reset` (clears the library
   object prefixes too). In the `test` environment: reset and re-seed after the migrations 0015-0020 are applied.
   Accepted test-only risk: an API image older than this feature, still running during a rolling deploy, writes assets
   without registry rows; a library read of such an asset fails loudly (500) until the database is reset and re-seeded.
1. `DATA_SOURCE=mock npm run dev` (or Postgres per `env.README.md`), sign in as an editor.
2. Create a word: `POST /api/words {"languageCode":"en","text":"book","segments":[],"gloss":"a set of pages","tags":["noun"]}`.
3. `GET /api/library/summary?language=en` shows `word.total` +1 at once and `latestSnapshotId: null`.
4. `GET /api/library/assets?language=en&type=word&audio=missing&q=boo` lists it with key `en.word.book`.
5. `PUT /api/words/{id}/audio` (multipart `file`), then the same list with `audio=linked` includes it immediately.
6. `POST /api/syllables {"languageCode":"en","text":"ba"}`, `PUT /api/syllables/{id}/audio`.
7. `POST /api/library/snapshots {"languageCode":"en"}` gives `en-<today>.1` (201, `unchanged:false`); repeat: 200,
   same id, `unchanged:true`; change a word, repeat: `.2`.
8. `GET /api/library/assets/{id}` of a word an FTM content references shows `usedBy`; `usedBy=<unknown uuid>` is 400.
9. Gates (in Docker, see CLAUDE.md): `npm run typecheck && npm run lint && npm run test:coverage`, then `npm run test:db`.
