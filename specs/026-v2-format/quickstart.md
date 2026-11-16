# Quickstart: v2 format (spec 026)

```ts
import { createV2Validator, languagePath, appId } from '@/features/v2-format';

const v2 = createV2Validator();
const check = v2.languageFile(json);          // { valid: true } | { valid: false, issues: [{ path, message }] }
const key = languagePath('spanish');          // static/v2/languages/spanish.json
const id = appId('crwp', 'cat', 'spanish');   // crwp:cat::spanish
```

Run the feature's scenarios without a database:

```sh
npx jest src/features/v2-format
```
