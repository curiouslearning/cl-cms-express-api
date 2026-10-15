# Research: Public phonics audio

## R1 ETag and 304

- **Decision**: a strong ETag `"<base64url SHA-256 of the bytes>"`, set before `res.send`. Express 5's `res.send`
  keeps an ETag that is already set and answers 304 (dropping the body and content headers) when `req.fresh` is true,
  which implements `If-None-Match` (lists, weak comparison, `*`).
- **Rationale**: the bytes are read whole anyway (the signed-in route does the same); hashing ≤ 5 MB is cheap; the tag
  is identical for the memory, local and GCS drivers (GCS's own md5/generation metadata is not exposed by the
  `ObjectStore` port, and the local driver has none).
- **Alternatives**: the row's `updatedAt` (not every driver-level replacement changes it, and sounds share no
  per-file stamp); the object key (same key when a file is replaced with the same type) — rejected.

## R2 Cache-Control

- **Decision**: `no-cache` on every response of the two public mounts (set by a router-level middleware, so errors
  carry it too). Success responses additionally carry the ETag, so revalidation is a 304.
- **Rationale**: contract §5 ("files are replaced in place"); mirrors how `/api/public/contents` sets `no-store` for
  all of its responses.

## R3 CORS, rate limit, case

- **Decision**: mount the routers with `access: 'public', anyOrigin: true`. The existing CORS middleware then gives
  `*` on every response and preflight under those prefixes (case-insensitive), and `mountRateLimits` already limits
  everything under `/api` except previews.

## R4 Public base of `publicAudioUrl`

- **Decision**: move `publicBaseOf(req, publicApiBase)` from `apps.routes.ts` to `src/shared/http/public-base.ts`;
  apps and phonics routes both call it and pass the result to their services.
- **Rationale**: one rule for every public URL (contract: "built from `PUBLIC_API_BASE` like `publicUrl`"); features
  must not import each other's internals.

## R5 `x-cms-source`

- **Decision**: `ajv.addKeyword({ keyword: 'x-cms-source' })` next to `x-schema-version`, exactly as the contract
  states (annotation, no `schemaType`, no validate function).
- **Rationale**: an annotation must never refuse a schema or a document; unknown values are the CMS frontend's
  concern (ignored there).

## R6 Both object-store drivers

- **Decision**: the public routes read through the `ObjectStore` port like the signed-in ones; API scenarios run the
  public routes on the memory store (default), a local directory store and the GCS driver over an in-memory fake
  bucket (the fake used by the driver's own tests, moved to `test/support/`).

## R7 Byte ranges (not done)

- Browsers' `<audio>` may send `Range`; the API answers 200 with the whole file (≤ 5 MB), which Chrome/Firefox accept.
  Safari prefers 206 support for media elements. Not in contract §5; recorded as a follow-up.
