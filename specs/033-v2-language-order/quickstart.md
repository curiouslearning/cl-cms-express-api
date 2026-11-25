# Quickstart: the language order rule (spec 033)

## Use it

```ts
import { compareIndexLanguages } from '@/features/v2-format';

languages.sort(compareIndexLanguages); // by englishName ignoring case and accents, then code
```

`createV2Validator().index(data)` refuses an index that is not in that order, at `/languages/<i>`.

## Check it

```bash
npm run typecheck && npm run lint
npx jest src/features/v2-format src/features/v2-publish
npm run test:coverage
```

Run the gates in the `node:22-bookworm-slim` container as `env.README.md` describes ("Local Postgres"). No table and
no migration change; `npm run test:db` is run all the same, as CLAUDE.md asks before every commit.
