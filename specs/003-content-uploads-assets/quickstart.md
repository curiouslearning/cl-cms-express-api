# Quickstart: uploads, icons and preview (003)

```sh
cd cl-cms-express-api
npm run dev            # mock data; blobs under data/objects (OBJECT_STORE_DIR)
```

Sign in (see the 002 quickstart). Every role can upload:

```sh
curl -si -c jar.txt -H 'content-type: application/json' -d '{"role":"contributor"}' localhost:3000/api/session
```

## Upload a language pack with an icon (US1)

```sh
# Any ZIP will do. The seeded packages under data/objects are tiny real ones, and so are their icons.
ZIP=$(ls data/objects/zips/ftm-lang-fr-v1-*.zip | grep -v '\.type$'); ICON=$(ls data/objects/icons/*.png | head -1)
curl -s -b jar.txt -H 'Idempotency-Key: demo-fr-1' \
  -F kind=lang -F engineSlug=ftm -F langCode=fr -F versionNotes='Demo' \
  -F "file=@$ZIP" -F "icon=@$ICON" localhost:3000/api/content-items
# 201 {"item":{"kind":"lang","version":3,"status":"development","hasIcon":true,…},"autoAddedTo":"a000…0004","deduped":false}
# Same command again: 200 … "deduped":true
```

## Engine and book uploads (US2)

```sh
curl -s -b jar.txt -H 'content-type: application/json' -d '{"slug":"word-builder","confirmed":true}' \
  localhost:3000/api/engine-slugs
curl -s -b jar.txt -F kind=engine -F engineSlug=word-builder -F title='Word Builder' \
  -F urlTemplate='https://apps.example.org/wb/?cr_lang={lang}' -F "file=@$ZIP" localhost:3000/api/content-items
```

## Icons and preview (US4)

```sh
curl -s -b jar.txt -o icon.png localhost:3000/api/content-items/c0000000-0000-4000-8000-000000000003/icon
curl -s -b jar.txt -H 'content-type: application/json' -d '{}' \
  localhost:3000/api/content-items/c0000000-0000-4000-8000-000000000003/previews
# → {"entryUrl":"/api/previews/<token>/?cr_lang=en", …}; open it in a browser (no cookie needed)
```

## Test accounts (one per role)

| Email | Role |
|---|---|
| admin@curiouslearning.org | admin |
| editor@curiouslearning.org | user (editor) |
| contributor@curiouslearning.org | contributor |

Checked on 2026-10-02 against `npm run build && node dist/server.js` (`NODE_ENV=development`, with a fresh
`OBJECT_STORE_DIR`):
- the seeded objects are written once (13 ZIPs and 8 icons);
- the upload answers 201, then 200 on replay;
- the engine initializes;
- the icon is `image/png`;
- the preview entry and its JSON assets load without credentials.
