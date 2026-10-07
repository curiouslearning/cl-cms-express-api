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

Recorded by T005 on 2026-10-07 (Windows 11, Git Bash 5.3, Node 22.23.2), after `rm -rf node_modules && npm ci`:

| Check | Result |
|---|---|
| `npm ci` | pass (no native build) |
| `npm run typecheck` | pass |
| `npm run lint` | pass |
| `npm run test:coverage` | pass: 43 suites, 558 tests; coverage 97.02% statements, 89.06% branches, 96.92% functions, 98.22% lines |
| `npm run build` | pass |
| `bash -n scripts/ci/*.sh` | pass (7 scripts) |
| shellcheck v0.11.0 `-x` | no findings |
| `circleci config validate` (CLI 1.2.0, checksum-verified) | `Config file at ".circleci/config.yml" is valid.` |
| `check-deploy-env.sh deploy/test.env.yaml test private` | `OK for test (private access, mock sign-in on)` |
| `check-deploy-env.sh deploy/prod.env.yaml prod public` | refused, exit 1: `mock sign-in is on (...); it is never allowed in prod` (intended) |
| YAML parse of the config and both env files | ok |
| Local `docker build` | not run: no Docker on this machine. `gates` runs it in CI; the Dockerfile is unchanged and checked by `container.service.feature` |

Not checkable here (no CircleCI or GCP access): the OIDC login, push, deploy, identity token and promotion against
real services. `docs/deploy.md` "Not yet proven against real GCP" lists what to watch on the first runs.
