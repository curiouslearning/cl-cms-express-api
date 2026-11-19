# Quickstart: game asset requirements (spec 029)

On the dev API (`http://localhost:5713`, mock sign-in), as an admin:

```sh
B=http://localhost:5713; J=$(mktemp -d)
curl -s -c $J/c -H 'Content-Type: application/json' -d '{"role":"admin"}' $B/api/session -o /dev/null

# The list in use for FTM (its built-in draft until a version is active), and a check in English
curl -s -b $J/c $B/api/requirements/ftm
curl -s -b $J/c "$B/api/requirements/ftm/check?language=en"

# A game with no list answers "no-requirements"; an unknown language is a 404
curl -s -b $J/c "$B/api/requirements/crwp/check?language=en"
curl -s -b $J/c "$B/api/requirements/ftm/check?language=xx"

# On a database where FTM has no versions yet: save one (the first one becomes active), then read the versions and
# the log. With versions saved, send the latest revision as baseRevision instead of null.
curl -s -b $J/c -H 'Content-Type: application/json' $B/api/requirements/ftm \
  -d '{"note":"First list","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","minCount":26,
       "validations":[{"type":"audioRequired","severity":"blocking"}]}],"baseRevision":null}'
curl -s -b $J/c $B/api/requirements/ftm/versions
curl -s -b $J/c $B/api/requirements/ftm/log

# Dry run a book's list on top of its game's (stores nothing)
curl -s -b $J/c -H 'Content-Type: application/json' $B/api/requirements/crwp/cores/the-cat/dry-run \
  -d '{"language":"en","rules":[{"key":"cat-words","label":"Words","assetType":"word","minCount":8}]}'

# Upload a book ZIP whose asset-requirements.json becomes a version that waits for an admin
curl -s -b $J/c -H "Idempotency-Key: $(cat /proc/sys/kernel/random/uuid)" \
  --form-string kind=core --form-string engineSlug=crwp --form-string bookSlug=the-cat \
  --form-string bookTitle= --form-string versionNotes=test -F "file=@the-cat.zip;type=application/zip" \
  $B/api/content-items        # the answer's "requirements": { "outcome": "saved", "revision": N }
```

Run the feature's scenarios without a database, and its repository and API scenarios on Postgres:

```sh
npx jest src/features/requirements src/features/content-items
npm run test:db
```
