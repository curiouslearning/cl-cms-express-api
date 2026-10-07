# Quickstart: production hardening (004)

```sh
cd cl-cms-express-api
cp .env.example .env          # every variable is explained there and in env.README.md
npm run build && npm start    # reads .env; JSON logs on stdout

curl -si localhost:3000/health/live
curl -si localhost:3000/health/ready      # 200 ready, with database + objectStore checks
curl -si -H 'X-Request-Id: demo-1' localhost:3000/api/me | grep -i x-request-id
#   …and the log line: {"time":…,"level":"info","msg":"request completed","reqId":"demo-1",…}

for i in $(seq 1 11); do curl -s -o /dev/null -w '%{http_code} ' -H 'content-type: application/json' \
  -d '{"role":"user"}' localhost:3000/api/session; done      # …201 ×10, then 429

kill -TERM <pid>              # readiness turns 503 "draining", in-flight requests finish, exit 0
```

Container (needs Docker, which this build environment lacks):

```sh
docker build -t cl-cms-api .
docker run --rm -p 3000:3000 -e ALLOW_MOCK_AUTH=true cl-cms-api   # mock auth must be explicitly allowed in production
```
