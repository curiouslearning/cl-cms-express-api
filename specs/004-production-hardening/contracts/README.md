# Contracts for 004

`docs/openapi.yaml` gains `/health/live`, `/health/ready` (T004) and the `TooManyRequests` (429) response (T005),
each in the task that implements it. `/health` stays as the liveness alias. No SPA-facing operation changes.
Responses gain `X-Request-Id` and the `RateLimit-*` headers, and CORS exposes them.
