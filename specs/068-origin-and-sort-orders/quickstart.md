# Quickstart

```bash
npx jest src/shared/http/__tests__/origin.api.steps.ts \
  src/features/languages/__tests__/languages.order.service.steps.ts \
  src/features/engines/__tests__/engines.order.service.steps.ts \
  src/features/apps/__tests__/apps.order.service.steps.ts
```

Expected: untrusted origins are refused on signed-in changes, trusted ones and missing `Origin` pass; the three
features' lists sort in root-collation order while `localeCompare` is replaced.
