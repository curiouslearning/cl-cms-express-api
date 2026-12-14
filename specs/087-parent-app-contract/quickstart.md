# Quickstart: v2 reading contract for the parent app team

1. `npx jest src/features/developer-spec` — service, API, MCP and samples scenarios pass.
2. `npm run dev`, then `curl localhost:<port>/api/public/developer-spec` lists three documents, and
   `curl localhost:<port>/api/public/developer-spec/parent-app-contract` prints the page.
3. Change one value in `docs/game-developer-spec/parent-app-samples/static/v2/index.json`: the samples scenario fails
   naming the file. Revert.
4. After a change to the fixtures or the generator: `UPDATE_PARENT_APP_SAMPLES=1 npx jest developer-spec.samples`,
   review the diff, update the page's embedded blocks if the scenario names one.
