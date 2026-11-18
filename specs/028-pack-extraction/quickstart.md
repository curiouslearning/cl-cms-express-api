# Quickstart: validating pack extraction (spec 028, CLT-204)

## 1. Automated (every task commit)

Gates in the `node:22-bookworm-slim` container, one at a time (see `env.README.md`):

```bash
npm run typecheck && npm run lint && npm run test:coverage
npm run test:db   # T005 migration round-trip, repository contract with the new columns
```

Scenario files that prove the spec (see tasks.md for the full list):

- `src/shared/storage/__tests__/object-store.service.feature`, `gcs-object-store.service.feature`,
  `content-store.service.feature`: options, `putStream`, create-only, key rules.
- `src/shared/zip/__tests__/zip-reader.service.feature`: entries, streaming, symlink attributes, bad names, CRC32.
- `src/features/content-items/__tests__/content-items.pack-entries.service.feature`: classification, case clash, limits.
- `src/features/content-items/__tests__/content-items.pack-rewrites.service.feature`: POC golden files.
- `src/features/content-items/__tests__/content-items.packs.service.feature`: `extractPack` and `storePackIcon` with
  fixture ZIPs.
- `src/features/content-items/__tests__/content-items.uploads.api.feature`: through HTTP.

## 2. Producing the POC golden files (T004, once)

T004 writes the generator as a code block in `src/features/content-items/__tests__/fixtures/pack-rewrites/README.md`
(text, not a source file, so typecheck and lint never see an import from outside the repository). The block imports
`rewriteHtmlRootPaths` from `Curious-Learning-Deploy/lib/htmlPatch.ts` (read only) and applies it, and the two webpack
replaces copied verbatim from `packStore.ts` :100-102, to the committed `input/` files, writing `expected/`. It is run
once by hand from the workspace root with `npx tsx` (not part of `npm test`; the POC is never edited). The port's
scenarios compare their output with `expected/` byte for byte.

## 3. Local end-to-end (local driver)

```bash
OBJECT_STORE_DRIVER=local npm run dev     # content goes to data/content, uploads to data/objects
curl -s -X POST localhost:5713/api/content-items -H 'X-Mock-User: editor' \
  -F kind=lang -F engineSlug=ftm -F langCode=fr -F file=@pack.zip -F icon=@icon.png
find data/content/static/packs/<itemId> | head
jq '.totalBytes, (.files|length)' data/content/static/packs/<itemId>/manifest.json
ls -l data/content/static/icons/<itemId>.png
```

Expected: the files, the manifest (passes `createV2Validator().packManifest`), the icon; the API log has one
`pack extracted` line with `itemId`, `durationMs`, `files`, `bytes`. Re-sending with the same `Idempotency-Key`
answers 200 and the folder does not change.

## 4. Memory check (SC-004, by hand, once)

Upload a ~200 MB engine ZIP locally and watch the API process: `ps -o rss= -p <pid>` every second. Pass: the highest
RSS during the extraction is less than 50 MB above the RSS just before the upload.

## 5. After deploy to test (operational, Miguel or the orchestrator)

- **OA-1**: upload the biggest engine pack; read `durationMs`, `files` and `bytes` in the `pack extracted` log line and
  record them as a comment on CLT-204. Over ~60 s, or uploads start failing: open a job ticket. The pack must fit the
  caps `PACK_MAX_FILES` = 2000 and `PACK_MAX_BYTES` = 300 MiB; if the upload is refused with "the limit is ...
  (setting PACK_MAX_...)", raise that setting on the VM (no code change) and upload again.
- **OA-2** byte-for-byte: for one FTM pack and one CRWP pack, extract the same ZIP with the POC (`ensurePack` output
  in `.data/pack-cache/<id>-v<n>-hp2/`) and download the API's pack
  (`gsutil -m cp -r gs://cl-cms-test-content/static/packs/<itemId>/files ./api`), then
  `diff -r poc-pack api/files` (ignoring `.cr-pack.json`). Expect no difference, except names containing `..` (kept by
  the API, dropped by the POC; research R8). Compare the manifests' `files[]` (`jq -S`), ignoring `itemId`.
- Public read: `curl -I https://storage.googleapis.com/cl-cms-test-content/static/packs/<itemId>/manifest.json` shows
  `Cache-Control: public, max-age=31536000, immutable` and `Content-Type: application/json`.
- `static/ping.txt` is still there.
