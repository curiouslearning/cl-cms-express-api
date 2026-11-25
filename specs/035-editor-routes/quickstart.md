# Quickstart: Editor routes (spec 035, CLT-213)

Run against the mock data (`DATA_SOURCE=mock npm run dev`) with the test identity header, or through the scenarios:

```bash
npm test -- language-apps.api content-items.delete.api content-items.cleanup.api
```

By hand (editor):

```bash
curl -s localhost:5713/api/languages/en/apps -H 'X-Mock-User: editor@curiouslearning.org'
curl -s -X PUT localhost:5713/api/languages/en/apps/ftm/state -H 'Content-Type: application/json' \
  -H 'X-Mock-User: editor@curiouslearning.org' -d '{"state":"off"}'
curl -s -X PUT localhost:5713/api/languages/en/apps/order -H 'Content-Type: application/json' \
  -H 'X-Mock-User: editor@curiouslearning.org' -d '{"appKeys":["crwp:the-cat","ftm"]}'
curl -s -X DELETE localhost:5713/api/languages/en/apps/ftm/override -H 'X-Mock-User: editor@curiouslearning.org'
curl -s -X DELETE 'localhost:5713/api/content-items/<id>?force=true' -H 'X-Mock-User: editor@curiouslearning.org'
```

The mock sign-in header only works where the server honours the test identity (tests, `AUTH_PROVIDER=mock`).
