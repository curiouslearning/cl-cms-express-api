# Quickstart: Publish v2 content (spec 032)

## Try it locally (after implementation)

```bash
# Sign in with a session (mock auth), then publish and read the live revision.
curl -c jar -X POST localhost:5713/api/session -H 'content-type: application/json' \
  -d '{"email":"editor@curiouslearning.org"}'
curl -b jar -X POST localhost:5713/api/revisions        # 201, or 422 NOTHING_TO_PUBLISH on fixture data
curl -b jar localhost:5713/api/revisions/live            # { "live": …or null, "running": …or null }
```

With the fixtures no language is publishable (every seeded pack predates spec 028), so a fresh local stack answers
`422 NOTHING_TO_PUBLISH`. Upload an engine pack and a language pack with an icon through the CMS first; the files then
appear under `data/content/static/v2/`.

## Check it

```bash
cd "$CL_WORKSPACE/.ai-workspace/cl-cms-express-api-clt209"
npm run typecheck && npm run lint
npx jest src/features/revisions src/shared/http/__tests__/contract.steps.ts
npm run test:coverage
npm run test:db            # migration 0027 round-trip, repository contract and API scenarios on Postgres
```

Run the gates in the `node:22-bookworm-slim` container as `env.README.md` describes.
