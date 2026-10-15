# Quickstart: Phonics (009)

Local Postgres (Laragon, `postgres://cms:cms@localhost:5432/cms`, see env.README.md "Local Postgres").

```bash
cp .env.example .env            # DATA_SOURCE=postgres, OBJECT_STORE_DRIVER=local (default)
npm ci
npm run db:migrate              # adds graphemes, phonemes, grapheme_sounds, words, word_segments
npm run db:seed                 # fixtures, now including English a–z (idempotent)
npm run db:seed:ftm             # FTM English tiles, words and audio (local DB only; idempotent)
npm run db:seed:ftm             # second run: reports 0 created and 0 attached
npm run dev
```

`db:seed:ftm` reads `FTM_SOURCE_DIR` (default
`../Curious-Learning-Deploy/bundled-content/engines/ftm/lang/english`, holding `ftm_english.json` and `audios/`).
Files go to the configured object store (`OBJECT_STORE_DIR`, default `data/objects`).

Smoke test (mock sign-in):

```bash
curl -s -c jar -H 'content-type: application/json' -d '{"role":"user"}' localhost:3000/api/session
curl -s -b jar 'localhost:3000/api/graphemes?language=en'
curl -s -b jar -o a.mp3 -D - 'localhost:3000/api/graphemes/<graphemeId>/sounds/<soundId>/audio'
curl -s -b jar 'localhost:3000/api/words?language=en'      # "cat": segments c·a·t
```

Deployed environments: `OBJECT_STORE_DRIVER=gcs` and `GCS_CMS_BUCKET=<bucket>`; credentials come from the Cloud Run
service account (Application Default Credentials), never from key files.
