# Quickstart: Activity library (CLT-132)

## Tests (mock data, no database)

```bash
npx jest src/features/activity-library src/features/language-assets src/shared/http/__tests__/contract src/features/__tests__/architecture
```

Expect every scenario of `activity-library.service.feature` and `activity-library.api.feature` to pass, the contract
test to match `docs/openapi.yaml`, and the architecture test to accept the new folder.

## By hand

```bash
DATA_SOURCE=mock npm run dev
```

With the mock auth header of any role (see `README.md`):

1. `GET /api/activity-library` → Curious Reader (book player) with My Family and The Cat; Feed The Monster (game) with
   en, es, fr; `letter-trace` not initialized. See [the contract](contracts/activity-library-api.md).
2. `GET /api/activity-library/ftm` → FTM's two engine versions (v2 first), its settings and its requirements summary
   (the built-in draft: `revision: null`).
3. `GET /api/activity-library/crwp/languages/sw?book=my-family` → two versions, app `crwp:my-family`, its check.
4. `GET /api/activity-library/ftm/languages/xx` → 404; without a credential → 401.
