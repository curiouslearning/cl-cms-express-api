# Quickstart: exercising the 002 contract

Start the API with mock data and mock auth (the defaults):

```sh
cd cl-cms-express-api
npm run dev                      # http://localhost:3000, DATA_SOURCE=mock, AUTH_PROVIDER=mock
```

## Sign in, browse, sign out (User Story 1)

```sh
curl -s localhost:3000/api/me
# {"authenticated":false,"provider":"mock","user":null}

curl -si -c jar.txt -H 'content-type: application/json' -d '{"role":"user"}' localhost:3000/api/session
# 201, Set-Cookie: cl_cms_session=…; Path=/; HttpOnly; SameSite=Lax

curl -s -b jar.txt localhost:3000/api/content-items | head -c 300
curl -s -b jar.txt localhost:3000/api/publishing
curl -si -b jar.txt -X DELETE localhost:3000/api/session        # 204
curl -si -b jar.txt localhost:3000/api/engines                  # 401 {"error":{"code":"UNAUTHENTICATED",…}}
```

Sign in as a specific user with `-d '{"email":"admin@curiouslearning.org"}'`.

## A bearer token cannot escalate (User Story 2)

```sh
curl -si -c jar.txt -H 'content-type: application/json' -d '{"role":"user"}' localhost:3000/api/session
TOKEN=$(curl -s -b jar.txt -H 'content-type: application/json' -d '{"name":"cli","permission":"edit"}' \
  localhost:3000/api/mcp-tokens | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')
curl -s -H "authorization: Bearer $TOKEN" localhost:3000/api/content-items | head -c 100   # 200
curl -si -H "authorization: Bearer $TOKEN" localhost:3000/api/mcp-tokens                  # 403
```

## Delivery (User Story 4)

```sh
curl -s -b jar.txt -X PATCH -H 'content-type: application/json' -d '{"orientation":"landscape"}' \
  localhost:3000/api/engines/ftm
curl -s -b jar.txt localhost:3000/api/publishing             # publish.state = "pending"
curl -si -b jar.txt -X POST localhost:3000/api/publishing/publish-requests   # 202
curl -s -b jar.txt localhost:3000/api/publishing             # publish.state = "succeeded", daysSincePublish 0
```

## Gates

```sh
npm run typecheck && npm run lint && npm test && npm run build
```

The contract test (`src/shared/http/__tests__/contract.feature`) fails if a mounted route and
`docs/openapi.yaml` diverge.
