# Quickstart: check the pipeline locally

Nothing here reaches CircleCI or GCP.

```bash
npm ci
npm run typecheck && npm run lint && npm run test:coverage && npm run build

# Scripts: syntax, and the safety check against the committed env files
for f in scripts/ci/*.sh; do bash -n "$f"; done
bash scripts/ci/check-deploy-env.sh deploy/test.env.yaml test private   # OK
bash scripts/ci/check-deploy-env.sh deploy/prod.env.yaml prod public    # refused while mock sign-in is on

# Config schema (CircleCI CLI, https://github.com/CircleCI-Public/circleci-cli/releases)
circleci config validate .circleci/config.yml
```

## Results

Recorded by T005.
