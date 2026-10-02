import { logicalKey, type ContentItemRecord } from './content-items.repository';
import type { Channel } from './content-items.types';

/**
 * The item each logical key resolves to on a channel. Production: the production row.
 * Development: the highest development version, falling back to production.
 */
export function activeItems(items: ContentItemRecord[], channel: Channel): Map<string, ContentItemRecord> {
  const groups = new Map<string, ContentItemRecord[]>();
  for (const item of items) {
    const key = logicalKey(item);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }

  const active = new Map<string, ContentItemRecord>();
  for (const [key, group] of groups) {
    const production = group.find((item) => item.status === 'production');
    const development = group
      .filter((item) => item.status === 'development')
      .sort((a, b) => b.version - a.version)[0];
    const chosen = channel === 'production' ? production : (development ?? production);
    if (chosen) active.set(key, chosen);
  }
  return active;
}
