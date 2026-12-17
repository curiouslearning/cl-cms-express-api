# Quickstart: spec documents at merge

While working on a branch for issue 137 that changes the DEVSPEC:

```sh
printf -- '- Jane Doe — Section 34 describes the spec-documents check.\n' > docs/specs/changes/137-devspec.md
npm run specs:check            # fragments well formed; counts skipped while a TESTSPEC fragment is pending
```

When the branch is brought up to date for merging (its last commit):

```sh
git merge origin/develop
npm run specs:stamp -- --dry-run   # see what will change
npm run specs:stamp
npm run specs:check -- --base origin/develop
git add -A docs/specs && git commit   # docs(<feature>): stamp the spec documents
```

If `develop` moves again before the merge: `git revert <stamp commit>`, `git merge origin/develop`, stamp again.
