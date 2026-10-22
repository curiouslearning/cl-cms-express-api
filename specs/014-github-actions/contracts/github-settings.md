# GitHub settings the user configures (cl-cms-react-app and cl-cms-express-api)

The workflows can't create these, and the agents must not. Do them in each repository unless a step says otherwise.
Order matters where noted. The same checklist is in both specs; the per-repository differences are marked.

## 1. Branches (before merging this feature)

1. Create `develop` from `main` (after this feature's branch has been merged into `main`, or create it now and merge
   the feature into it): `git push origin main:refs/heads/develop`.
2. Settings → General → Default branch → `develop`. Feature PRs then target `develop` by default.
3. Settings → General → Pull Requests: allow **merge commits**; turn **off** squash and rebase merging. Per-task commits
   must reach `main` unchanged (constitution) and release-please reads them.
4. Settings → General → "Automatically delete head branches": on (release-please re-creates its branch each release).

## 2. Rulesets (Settings → Rules → Rulesets → New branch ruleset)

**`develop`** (target: `develop`; enforcement: Active):
- Require a pull request before merging; 1 approval; dismiss stale approvals on push.
- Require status checks to pass, "Require branches to be up to date": on. Checks (source: GitHub Actions):
  - cl-cms-react-app: `verify`, `ci-scripts`, `workflows`
  - cl-cms-express-api: `gates`, `test-db`, `ci-scripts`, `workflows`
- Block force pushes; restrict deletions.
- Allowed merge methods: Merge.

**`main`** (target: `main`): the same, plus:
- Required approvals: 1 (2 if the team is big enough), "Require review from Code Owners" if you add a CODEOWNERS file.
- Bypass list: none. (The release PR merges like any other PR.)

**Tags** (only with the release App of step 4): New tag ruleset, target `v*`: restrict creations, updates and
deletions; bypass list: the release App. Only release-please can then make a release tag. Without the App, skip this
ruleset: the environments' tag rules, the reviewers and `check-release.sh` (tag on `main`) still apply.

## 3. Environments (Settings → Environments)

| Environment | Deployment branches and tags | Reviewers | Other |
|---|---|---|---|
| `development` | Selected branches: `develop` | none | — |
| `test` | Selected tags: `v*` | 1 required reviewer (a person or team who checks test) | — |
| `production` | Selected tags: `v*` | Required reviewers: the prod approvers (cms.md §7.14 row 1); **Prevent self-review**: on | Wait timer optional (e.g. 10 minutes, a last chance to cancel); "Allow administrators to bypass": **off** |

Environment variables: see `infra-contract.md` §4 (values from the tofu outputs). No environment secrets are needed.

## 4. Release token (recommended: a GitHub App)

Without it, release-please's PR gets no CI run (required checks never report) and needs a maintainer to close and
reopen it (research R3).

1. Organization settings → Developer settings → GitHub Apps → New GitHub App, e.g. `cl-cms-release`. Webhook: off.
   Repository permissions: **Contents: Read and write**, **Pull requests: Read and write**, **Issues: Read and write**
   (labels). Nothing else. Where can it be installed: only this account.
2. Generate a private key; install the App on the two repositories only.
3. In each repository: Settings → Secrets and variables → Actions:
   - Variable `RELEASE_APP_CLIENT_ID` = the App's Client ID;
   - Secret `RELEASE_APP_PRIVATE_KEY` = the private key (PEM).
   Leave both unset to use `GITHUB_TOKEN`.

## 5. Repository variables (Settings → Secrets and variables → Actions → Variables)

| Variable | Value | Effect |
|---|---|---|
| `DEVELOPMENT_DEPLOY_ENABLED` | unset now; `true` once the development project exists and its environment variables are set | Pushes to `develop` deploy to `development`; otherwise that job is skipped |
| `RELEASE_APP_CLIENT_ID` | step 4 | Release token |

## 6. Actions settings (Settings → Actions → General)

- Actions permissions: allow actions created by GitHub and **select non-GitHub actions**:
  `googleapis/release-please-action@*`, `google-github-actions/auth@*`, `google-github-actions/setup-gcloud@*`.
  Tick "Require actions to be pinned to a full-length commit SHA" if your plan offers it.
- Workflow permissions: **Read repository contents** (the default for new repos). Leave "Allow GitHub Actions to
  create and approve pull requests" **on** only if you run without the App (release-please opens its PR with
  `GITHUB_TOKEN`); off with the App.
- Fork pull request workflows: require approval for all outside collaborators.

## 7. Dependabot

Settings → Code security → Dependabot version updates: on (reads `.github/dependabot.yml`); Dependabot alerts and
security updates: on.

## 8. After the first green GitHub deploy

- Schedule the CircleCI retirement task (both repos): delete `.circleci/`, the CircleCI-only parts of `scripts/ci`, the
  CircleCI WIF provider and contexts.
- Turn off the CircleCI project.
