# Quickstart: validate the boot check and the documents

## Boot check, locally

```bash
npm ci
bash scripts/ci/boot-check.sh                       # port 5719
BOOT_CHECK_PORT=5799 bash scripts/ci/boot-check.sh  # when 5719 is taken
```

Expected: the build output, `/health/live answered 200`, `/health/ready answered 200`, `boot check passed`, exit 0;
afterwards nothing listens on the port.

## Scenarios

```bash
npx jest src/shared/runtime/__tests__/boot-check.service.steps.ts \
         src/shared/runtime/__tests__/workflows.service.steps.ts \
         src/shared/runtime/__tests__/deploy-scripts.service.steps.ts
```

In CI the `ci-scripts` job also runs `shellcheck` on the script and `workflows` runs `actionlint` and `zizmor`.

## Documents

- `docs/openapi.yaml` preamble: compare with `src/app.ts` (`GENERAL_LIMIT_EXEMPT`, `mountRateLimits`) and the mount
  table; the contract test (`npm test`) still passes.
- README "Operations", "Backfilling packs" and "Public content": no person named; uploads and Publish named as writers.
- PRD R-37, R-44, R-45; DEVSPEC 34.1 and 36; TESTSPEC 5, 35, 43.
