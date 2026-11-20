# Quickstart: Generate the v2 files (spec 031)

## Use it (T7 / T19)

Until T7 adds `loadV2Snapshot` (`v2-publish.snapshot.ts`), a caller builds the snapshot by hand:

```ts
import { assembleLanguageApps, loadLanguageAppsInputs } from '@/features/language-apps';
import { createV2Validator } from '@/features/v2-format';
import { generateV2Files, V2GenerateError } from '@/features/v2-publish';

const validator = createV2Validator();                     // compile once per service factory
const languages = await repos.languages.findAll();
const inputs = await loadLanguageAppsInputs(appListDeps);  // one load for every language
const files = generateV2Files(
  {
    revision: nextRevision,
    publishedAt: now().toISOString(),
    languages: languages.map((language) => ({ language, apps: assembleLanguageApps(inputs, language.code) })),
  },
  validator,
);
for (const [path, json] of files) { /* T7 decides the write order and handles stale language files */ }
```

## Check it

```bash
cd "$CL_WORKSPACE/.ai-workspace/cl-cms-express-api-clt207"
npm run typecheck && npm run lint
npx jest src/features/v2-publish src/features/language-apps/__tests__/language-apps.live-version.steps.ts
npm run test:coverage
```

Run the gates in the `node:22-bookworm-slim` container as `env.README.md` describes. No database is needed
(`npm run test:db` is unaffected: no table, no migration).
