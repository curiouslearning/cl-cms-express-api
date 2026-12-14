# Research: v2 reading contract for the parent app team

## R1. Where the page lives
- **Decision**: a third catalogue document `parent-app-contract` in `docs/game-developer-spec/`.
- **Rationale**: the issue says "extends the developer spec page"; the catalogue is the developer spec's extension
  point (spec 038); routes, MCP tool, start-up checks and the Dockerfile copy already cover it.
- **Alternatives**: a new section in `game-developer-spec.md` (mixes two audiences and grows the main spec past half
  the MCP limit risk); a new feature or route (new format surface, against "no new format").

## R2. How the samples are produced
- **Decision**: in a test, build the test app on the mock repositories (fixtures), run `backfillPacks` (real
  `extractPack` and `storePackIcon` on the fixture ZIPs and icons), then `POST /api/revisions` as an editor; read the
  written files from the in-memory content store.
- **Rationale**: every step is production code: the files are exactly what a publish writes from that data. The
  publish clock is fixed in tests (2026-11-20T09:30:00.000Z) and the fixture ZIPs are byte-deterministic, so the output
  is stable (checked by running twice).
- **Alternatives**: calling `generateV2Files` with hand-made snapshots (the `v2-publish` test builders) — not the
  repository's fixtures, and skips the snapshot loader, asset set and pack extraction; the `examples/` folder of
  `v2-format` — hand-written, not generator output.

## R3. Comparison rule
- **Decision**: parse both sides and compare with deep equality (`toEqual`); the one pack file is compared as bytes.
- **Rationale**: samples are pretty-printed for humans; the CMS writes `JSON.stringify` without spaces. Array order
  matters and is kept by deep equality.

## R4. Getting samples to readers
- **Decision**: embed `index.json`, `languages/en.json` and the core pack manifest in the page in fenced blocks, each
  preceded by `<!-- sample: <path> -->`; the test checks each embedded block equals its file.
- **Rationale**: the page is the served artifact; no new route (YAGNI).

## R5. Facts the page states, and where they come from
| Fact | Source |
|---|---|
| Paths relative to the bucket base URL | `v2-format.paths.ts`, schema descriptions, DEVSPEC 32 |
| Index: only active languages with ≥ 1 visible app; order by englishName, then code | `v2-publish.generate.ts`, `v2-format.order.ts` |
| App id `<engine>[:<book>]::<lang>`, opaque | `v2-format.paths.ts` `appId` |
| Packs: one engine, one lang, one core iff book; each `{kind,id,size}` | language schema, DEVSPEC 23.2 |
| Pack manifest `{itemId, version, patchVersion, indexRel, files[{path,size,md5,sha256}], totalBytes}`; files at `static/packs/<id>/files/<path>` | `v2-format.types.ts`, `content-items.packs.ts` |
| Pack files and icons immutable per id; `public, max-age=31536000, immutable` | `content-items.pack-entries.ts` `PACK_CACHE_CONTROL`, `storePackIcon` |
| v2 JSON files `application/json`, `public, max-age=60` | `revisions.service.ts` |
| Write order: language files, then index | `revisions.service.ts` `writeFiles` |
| Every publish rewrites every published language file with the new revision | `generateV2Files` |
| A dropped language's old file stays in the bucket | `revisions.api.feature` "A retired language leaves the index; its old file stays" |
| Rollback restamps `revision` (and index `publishedAt`), keeps the rest | `revisions.service.ts` `restamp` |
| Deletes keep packs of the live and the 10 latest revisions | DEVSPEC 25.5, `createRevisionPackReferences` |
| schemaVersion 2 const; optional additions keep 2; breaking → 3; ignore unknown fields | schema descriptions, DEVSPEC 23.4 |
| `assets` informational, no download paths | `V2LanguageAsset` doc comment, language schema |
| Old app model (numeric `appId`, `zips[]` with `packId`, `static/manifests/…`) | `cl_parents_app_expo` `lib/manifest.ts`, `lib/types.ts`, `lib/packDownload.ts` (read only) |
