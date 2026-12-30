# Feature Specification: Clear the CDN cache on Publish

**Feature Branch**: `49-cdn-purge` (from `origin/develop` at `f7f31632`)

**Created**: 2026-12-30

**Status**: Clarified and analysed by the agent; building.

**Input**: Git Issue #49. The product owner decided on 2026-12-30: build the purge step for Cloudflare, switched off until
its settings exist. The CDN itself (#48) is not chosen for certain and not applied.

**Issue**: #49 in curiouslearning/cl-cms-express-api. **Depends on**: #48 (only to try it for real).

**Roadmap**: Release milestone (Manifest v2), which tracks the Cutover Plan; not a roadmap stage.

**Requirements touched**: R-32 (Publish asks the CDN to purge). Read: R-34 (rollback), R-42.

## User Scenarios & Testing

### User Story 1 - A publish or rollback shows up straight away (Priority: P1)

**Independent test**: give the purger a fake HTTP function and publish.

1. **Given** the zone id, the token and the public content base are set, **When** a publish or rollback has written its
   files, **Then** Cloudflare is asked to purge exactly those files by full URL, at most 100 in one request.
2. **Given** any of the three is missing, **Then** nothing is called and nothing else changes.
3. **Given** Cloudflare refuses, fails or does not answer in time, **Then** the revision is still published, with the
   warning `CDN_PURGE_FAILED` and one fixed message, and the reason is logged.
4. **Given** any outcome, **Then** the token is in no log line, error message, warning or response.

## Requirements

- **FR-001**: With `CLOUDFLARE_ZONE_ID`, `CLOUDFLARE_CACHE_PURGE_TOKEN` and `CONTENT_PUBLIC_BASE_URL` all set, the purge
  port MUST call `POST https://api.cloudflare.com/client/v4/zones/{zone_id}/purge_cache` with `Authorization: Bearer`
  and `{"files": [base + path, ...]}`, at most 100 URLs per request.
- **FR-002**: With any of them missing (empty counts as missing) the purge MUST do nothing.
- **FR-003**: Each request has a 10 second limit, follows no redirect and is not retried; the first failed request ends
  the purge.
- **FR-004**: A purge failure MUST NOT fail the publish or rollback. The revision's warning message is fixed:
  "The CDN cache could not be cleared. Apps may see the previous files until the cached copies expire."
- **FR-005**: The reason (the request's number, the HTTP status and Cloudflare's error codes, never its messages) MUST be
  logged as a warning. The token MUST NOT appear in any log, error or response.
- **FR-006**: No migration, no new dependency, no new route, no change of a response's shape.

## Clarifications (answered by the agent)

- Q: Which public base? → A: `CONTENT_PUBLIC_BASE_URL`, the base of every public content link. When the CDN serves the
  content, that setting names the CDN's host; a second base setting could disagree with it.
- Q: Which names for the other two? → A: the ones already reserved in `.env.example`: `CLOUDFLARE_ZONE_ID` and
  `CLOUDFLARE_CACHE_PURGE_TOKEN`.
- Q: Purge by URL, prefix or everything? → A: by URL: the writes are known and it has the widest limits.
- Q: Where is the failure recorded? → A: in the revision's `warnings`, as today, and in the log.
- Q: Are dropped languages' files purged? → A: no: they are not rewritten, and the index (purged) no longer lists them.
- Q: QA files? → A: no: they are served with `no-cache`.

## Choices made while building

- The first failed request ends the purge (no storm, a bounded wait); the index is in the first request.
- Only URLs are sent, no `headers` objects: a copy Cloudflare cached for a request with an `Origin` header is not
  matched and expires on its own time.
- A base that is not in the zone is not refused at start-up: Cloudflare refuses the purge and the revision warns.

## Sources

Cloudflare documentation read on 2026-12-30: the API reference "Purge Cached Content"
(https://developers.cloudflare.com/api/resources/cache/methods/purge/) and the limits table of "Purge cache"
(https://developers.cloudflare.com/cache/how-to/purge-cache/, last modified 2026-09-29).
