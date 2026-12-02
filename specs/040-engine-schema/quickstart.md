# Quickstart: One gameplay data schema per engine

On a local API with the mocks (`DATA_SOURCE=mock npm run dev`, mock sign-in, as an admin):

```bash
# Admin: link the seeded FTM app to the ftm engine
curl -b cookies.txt -X PATCH http://localhost:5713/api/apps/40000000-0000-4000-8000-000000000001 \
  -H 'content-type: application/json' -d '{ "engineSlug": "ftm" }'

# Any signed-in role: the engine's schema
curl -b cookies.txt http://localhost:5713/api/engines/ftm/schema
# → { "engineSlug": "ftm", "app": { "name": "Feed The Monster", … }, "schema": { "revision": 1, … } }

# crwp has no app yet
curl -b cookies.txt http://localhost:5713/api/engines/crwp/schema
# → { "engineSlug": "crwp", "app": null, "schema": null }

# Admin: create an app for crwp
curl -b cookies.txt -X POST http://localhost:5713/api/apps -H 'content-type: application/json' \
  -d '{ "name": "Cat books", "url": "https://example.org/crwp", "engineSlug": "crwp" }'

# Admin: unlink the FTM app, or move it
curl -b cookies.txt -X PATCH http://localhost:5713/api/apps/40000000-0000-4000-8000-000000000001 \
  -H 'content-type: application/json' -d '{ "engineSlug": null }'
```

Production: after deploy, an admin links each existing app to its engine once (`PATCH /api/apps/{id}` with
`engineSlug`); until then the engines read `app: null`.
