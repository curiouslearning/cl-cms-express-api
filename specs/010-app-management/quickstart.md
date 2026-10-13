# Quickstart: App management

```bash
npm ci
npm run db:migrate && npm run db:seed     # DATA_SOURCE=postgres; or run with the mocks (default)
npm run dev
```

As the mock admin (`X-Mock-User` is test-only; in the browser, sign in with `POST /api/session`):

```bash
curl -b cookies -c cookies -H 'Content-Type: application/json' -d '{"email":"admin@curiouslearning.org"}' localhost:3000/api/session
curl -b cookies localhost:3000/api/apps
curl -b cookies localhost:3000/api/apps/40000000-0000-4000-8000-000000000001/contents?lang=en
# Register an app from its URL alone (the API fetches <url>/content-schema.json), then reload its schema later:
curl -b cookies -H 'Content-Type: application/json' -d '{"name":"FTM dev","url":"http://localhost:8080/"}' localhost:3000/api/apps
curl -b cookies -X POST localhost:3000/api/apps/<id>/schema/reload
# The launched game fetches, without credentials, from any origin:
curl -i -H 'Origin: http://localhost:8080' localhost:3000/api/public/contents/50000000-0000-4000-8000-000000000001
```

Launch URL: `http://localhost:8080/?content=` + `encodeURIComponent(content.publicUrl)`.
Set `PUBLIC_API_BASE` when the API is reached through another origin than the one serving the request.
