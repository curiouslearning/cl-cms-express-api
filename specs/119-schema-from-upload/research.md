# Research: Read the schema from an uploaded game

- **R1 Reader.** The shared `openZip` (yauzl, `validateEntrySizes`, strict names, CRC32 per entry) reads only the
  central directory and the one entry, so a 300 MiB game is never held in memory (the requirements reader's PIN N3
  reads the whole ZIP; not repeated here). The declared size is checked before opening the entry; the stream is also
  counted and stopped past the cap. Rejected: `fflate.unzipSync` (whole ZIP in memory).
- **R2 Limits.** 5 MB unpacked: the import route's body limit, the app-URL fetch limit and the developer spec's
  "at most 5 MB". No compressed-size limit is needed since the output is capped.
- **R3 Text.** `TextDecoder('utf-8', { fatal: true, ignoreBOM: false })` refuses invalid UTF-8 and drops one leading
  BOM; `findNul` (Git Issue #149) refuses U+0000 in any string or key after parsing (JSON can spell it `\u0000`).
- **R4 Conversion.** The existing `importJsonSchema` then `checkDefinition` through the versions service's `check`
  (limits, ReDoS guard, breaking-change suggestion). Errors refuse the file; warnings are kept.
- **R5 Store.** One row per app (`app_id` primary key), upserted. Rejected: a history table (no reader for it) and a
  schema version with a "proposed" state (the issue: no upload saves a schema).
- **R6 Save path.** Unchanged versions route with `importedFrom: { source: 'import-upload' }`; the web app dismisses
  the proposal after the save. Rejected: a dedicated "save proposal" route (the admin often edits first, for example
  the version string).
