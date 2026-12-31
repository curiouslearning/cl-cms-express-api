# Implementation Plan: Clear the CDN cache on Publish

**Spec**: [spec.md](spec.md)

## Approach

- `src/shared/cdn/cloudflare-cdn-purger.ts`: `createCdnPurger(settings, { fetch, timeoutMs })` behind the existing
  `CdnPurger` port; the no-op when a setting is missing. Node's `fetch`; the answer is parsed with Zod.
- `src/config/env.ts`: the two optional settings. `src/server.ts` passes the purger to `revisions`, as it passes
  `contentTarget`. Tests keep the recording purger, so nothing calls Cloudflare.
- `src/features/revisions`: the warning's message becomes fixed and the reason is logged.
- No migration.

## Constitution Check

I: the adapter is cross-cutting (`src/shared/cdn`). II: strict, no `any`. III: scenarios first. IV: settings and the
provider's answer go through Zod. V: no schema change. VII: no new dependency. VIII: one commit per task. No deviation.
