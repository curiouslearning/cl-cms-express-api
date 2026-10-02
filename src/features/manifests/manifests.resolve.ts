import { activeItems, logicalKey, type ContentItemRecord } from '@/features/content-items';
import type { EngineRecord } from '@/features/engines';
import type { LanguageRecord } from '@/features/languages';
import type { ManifestEntry, ResolvedEntry, ResolvedPack } from './manifests.types';

export interface ResolveContext {
  engineBySlug: Map<string, EngineRecord>;
  languageByCode: Map<string, LanguageRecord>;
  coreTitleByKey: Map<string, string>;
  items: ContentItemRecord[];
  active: { production: Map<string, ContentItemRecord>; development: Map<string, ContentItemRecord> };
}

export function buildResolveContext(input: {
  engines: EngineRecord[];
  cores: { engineSlug: string; slug: string; title: string }[];
  languages: LanguageRecord[];
  items: ContentItemRecord[];
}): ResolveContext {
  return {
    engineBySlug: new Map(input.engines.map((e) => [e.slug, e])),
    languageByCode: new Map(input.languages.map((l) => [l.code, l])),
    coreTitleByKey: new Map(input.cores.map((c) => [`${c.engineSlug}|${c.slug}`, c.title])),
    items: input.items,
    active: {
      production: activeItems(input.items, 'production'),
      development: activeItems(input.items, 'development'),
    },
  };
}

const pack = (name: string, item: ContentItemRecord): ResolvedPack => ({
  name,
  itemId: item.id,
  version: item.version,
  size: item.size,
  status: item.status,
});

/**
 * Resolves an entry's logical references to concrete packs on its channel. Channel-tracking
 * entries follow promote/demote; pinned or orphaned entries surface as problems.
 */
export function resolveEntry(ctx: ResolveContext, entry: ManifestEntry): ResolvedEntry {
  const problems: string[] = [];
  const packs: ResolvedPack[] = [];
  const engine = ctx.engineBySlug.get(entry.engineSlug);
  const language = ctx.languageByCode.get(entry.langCode);
  const active = ctx.active[entry.channel];
  const find = (kind: ContentItemRecord['kind'], bookSlug: string, langCode: string) =>
    active.get(logicalKey({ kind, engineSlug: entry.engineSlug, bookSlug, langCode }));

  if (!engine) problems.push(`Unknown engine "${entry.engineSlug}"`);
  if (!language) problems.push(`Unknown language "${entry.langCode}"`);

  if (engine) {
    const runtime = find('engine', '', '');
    if (runtime) packs.push(pack('core', runtime));
    else problems.push(`No engine runtime on the ${entry.channel} channel`);

    if (engine.hasCoreLevel) {
      if (!entry.bookSlug) {
        problems.push('Engine has a core level but the entry has no bookSlug');
      } else {
        const core = find('core', entry.bookSlug, '');
        if (core) packs.push(pack(`book-${entry.bookSlug}`, core));
        else problems.push(`No core pack "${entry.bookSlug}" on the ${entry.channel} channel`);
      }
    }
  }

  let langItem: ContentItemRecord | undefined;
  if (entry.pinnedVersion !== null) {
    const pinned = entry.pinnedVersion;
    const candidate = ctx.items.find(
      (item) =>
        item.kind === 'lang' &&
        item.engineSlug === entry.engineSlug &&
        item.bookSlug === entry.bookSlug &&
        item.langCode === entry.langCode &&
        item.version === pinned,
    );
    // Production entries must never leak development-only packs.
    if (!candidate) {
      problems.push(`Pinned language pack v${String(pinned)} no longer exists`);
    } else if (entry.channel === 'production' && candidate.status !== 'production') {
      problems.push(
        `Pinned language pack v${String(pinned)} is ${candidate.status}, not eligible for the production channel`,
      );
    } else {
      langItem = candidate;
    }
  } else {
    langItem = find('lang', entry.bookSlug, entry.langCode);
    if (!langItem) problems.push(`No language pack on the ${entry.channel} channel`);
  }
  if (langItem) packs.push(pack(`lang-${entry.langCode}`, langItem));

  const languageName = language?.displayName ?? entry.langCode;
  const defaultTitle = engine
    ? entry.bookSlug
      ? `${engine.title} — ${ctx.coreTitleByKey.get(`${entry.engineSlug}|${entry.bookSlug}`) ?? entry.bookSlug} — ${languageName}`
      : `${engine.title} — ${languageName}`
    : `${entry.engineSlug} — ${entry.langCode}`;

  return {
    entry,
    valid: problems.length === 0,
    development: entry.channel === 'development' || packs.some((p) => p.status === 'development'),
    problems,
    packs,
    title: entry.title ?? defaultTitle,
  };
}
