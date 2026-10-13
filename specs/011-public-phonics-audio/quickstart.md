# Quickstart: Public phonics audio

```bash
npm run build && npm start   # or npm run dev; a running server must be restarted to pick up the change
# sign in (mock auth) and keep the session cookie
curl -s -c jar -H 'Content-Type: application/json' -d '{"email":"editor@curiouslearning.org"}' http://localhost:3000/api/session
# upload audio to the seeded "a" sound
curl -s -b jar -X PUT -F 'file=@a.mp3;type=audio/mpeg' \
  http://localhost:3000/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio
# → { …, "hasAudio": true, "publicAudioUrl": "http://localhost:3000/api/public/graphemes/…/sounds/…/audio" }

# anonymously, from any origin
curl -si -H 'Origin: http://localhost:8080' \
  http://localhost:3000/api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio
# → 200, Content-Type: audio/mpeg, Access-Control-Allow-Origin: *, Cache-Control: no-cache, ETag: "…"
# repeat with -H 'If-None-Match: "<etag>"' → 304
```
