import type { Channel } from '@/features/content-items';

export const MANIFEST_TYPES = ['language', 'other'] as const;
/** `language` manifests are keyed to one language; `other` ones (tests, pilots) are dev-only. */
export type ManifestType = (typeof MANIFEST_TYPES)[number];

/** Protected `other` manifest: the default auto-add target, never editable or deletable. */
export const ALL_DEVELOPMENT_MANIFEST_NAME = 'all-development';

/** A logical content reference; packs are resolved against the live inventory. */
export interface ManifestEntry {
  engineSlug: string;
  /** "" for two-tier engines. */
  bookSlug: string;
  langCode: string;
  channel: Channel;
  /** Pin the lang pack to an exact version; null tracks the channel's active version. */
  pinnedVersion: number | null;
  title: string | null;
  userType: string | null;
  cacheable: boolean;
}

/** An entry as the API returns it: `bookSlug` is null rather than "" for two-tier engines. */
export type ManifestEntryView = Omit<ManifestEntry, 'bookSlug'> & { bookSlug: string | null };

export interface ResolvedPack {
  /** Physical ZIP token: "core", "book-<slug>" or "lang-<code>". */
  name: string;
  itemId: string;
  version: number;
  size: number;
  status: Channel;
}

export interface ResolvedEntry {
  entry: ManifestEntry;
  valid: boolean;
  /** True when the entry targets development or any resolved pack is still in development. */
  development: boolean;
  problems: string[];
  packs: ResolvedPack[];
  title: string;
}

/** A resolution as the API returns it. */
export type ResolvedEntryView = Omit<ResolvedEntry, 'entry'> & { entry: ManifestEntryView };

export interface ManifestSummary {
  id: string;
  type: ManifestType;
  name: string;
  /** Null for `other` manifests. */
  langCode: string | null;
  displayName: string;
  displayNameNative: string;
  description: string;
  enabled: boolean;
  devOnly: boolean;
  protected: boolean;
  entryCount: number;
  devEntryCount: number;
  brokenEntryCount: number;
  /** Where devices fetch the published document: `<publicBaseUrl>/static/manifests/<id>.json`. */
  publicUrl: string;
  updatedBy: string | null;
  updatedAt: string;
  createdAt: string;
}

export interface Manifest extends ManifestSummary {
  entries: ManifestEntryView[];
  resolved: ResolvedEntryView[];
}

export interface ManifestValidation {
  resolved: ResolvedEntryView[];
  brokenCount: number;
  devCount: number;
}
