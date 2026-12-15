/**
 * The one place that decides which version of a pack slot is live (spec 029, CLT-206 AC3; decision D4): today the
 * highest version number, whatever its status. A later status rule changes only this function. On equal versions
 * (which the version allocator never hands out) the greater item id wins, so the answer never depends on input order.
 */
export function pickLiveVersion<T extends { version: number; id: string }>(versions: readonly T[]): T | undefined {
  let live: T | undefined;
  for (const candidate of versions) {
    if (live === undefined || candidate.version > live.version || (candidate.version === live.version && candidate.id > live.id)) {
      live = candidate;
    }
  }
  return live;
}

/**
 * Source folders whose code must not choose versions itself (no reading a pack's `status`, no comparing `version`s):
 * they call {@link pickLiveVersion}. `__tests__/language-apps.live-version.service.feature` checks them. The v2 generator (T6,
 * spec 031) is here; the preview (T19) adds its folder; the inventory's MCP tools (CLT-159) get it passed in.
 */
export const LIVE_VERSION_GUARDED_FOLDERS: readonly string[] = [
  'src/features/language-apps',
  'src/features/v2-publish',
  'src/features/content-items/mcp',
];
