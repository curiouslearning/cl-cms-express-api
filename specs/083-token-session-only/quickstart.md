# Quickstart: check that tokens are refused

```bash
npx jest src/features/publishing/__tests__/publishing.api.steps.ts \
  src/features/content-items/__tests__/content-items.delete.api.steps.ts \
  src/features/content-items/__tests__/content-items.cleanup.api.steps.ts \
  src/features/content-items/__tests__/content-items.api.steps.ts \
  src/shared/http/__tests__/contract.steps.ts
```

Expected: every scenario passes, including, for each of the four routes, one where an edit token (and an upload
token) gets 403 "requires a signed-in session" and nothing changes, and one where a session still succeeds.

By hand against a local server (`npm run dev`), with a token `T` from `POST /api/mcp-tokens`:

```bash
curl -i -X POST -H "Authorization: Bearer $T" http://localhost:5713/api/publishing/rebuild-requests   # 403
```
