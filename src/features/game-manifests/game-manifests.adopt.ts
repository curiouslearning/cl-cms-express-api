import { randomUUID } from 'node:crypto';
import { assembleLanguageApps, type LanguageAppsInputs } from '@/features/language-apps';
import type { Logger } from '@/shared/http/logging';
import type { GameManifestEntryRecord, GameManifestsRepository } from './game-manifests.repository';

/** Who made the language manifests of the change-over. */
export const ADOPT_ACTOR = 'system';

export interface EnsureLanguageManifestsDeps {
  repository: Pick<GameManifestsRepository, 'findAll' | 'insert'>;
  /** Every language (retired ones too: their manifests are kept). */
  languages: () => Promise<readonly { code: string; displayName: string }[]>;
  slots: (langCodes: readonly string[]) => Promise<LanguageAppsInputs>;
  logger: Pick<Logger, 'info'>;
  now?: () => Date;
  newId?: () => string;
}

/**
 * The change-over (#121, Story 1): each language without a language manifest gets one made from its app list as it is
 * today: the apps that are not removed, in the list's order, with their own titles and on/off, each part pinned to the
 * version the list would send. A language that has one keeps it untouched, so running it again makes nothing. Runs at
 * start-up before the server serves; an error stops the start-up.
 */
export async function ensureLanguageManifests({
  repository,
  languages,
  slots,
  logger,
  now = () => new Date(),
  newId = randomUUID,
}: EnsureLanguageManifestsDeps): Promise<void> {
  // One query for every language manifest, not one per language, at every start.
  const [all, existing] = await Promise.all([languages(), repository.findAll({ purpose: 'language' })]);
  const having = new Set(existing.map((manifest) => manifest.langCode));
  const missing = all.filter((language) => !having.has(language.code));
  if (missing.length === 0) return;
  const inputs = await slots(missing.map((language) => language.code));
  for (const language of missing) {
    const id = newId();
    const at = now();
    const apps = assembleLanguageApps(inputs, language.code).apps.filter((app) => app.state !== 'removed');
    const entries: GameManifestEntryRecord[] = apps.map((app, index) => {
      const pin = (kind: string): string | null => app.packs.find((pack) => pack.kind === kind)?.id ?? null;
      return {
        manifestId: id,
        appKey: app.appKey,
        engineSlug: app.engineSlug,
        bookSlug: app.bookSlug ?? '',
        position: index + 1,
        engineItemId: pin('engine'),
        coreItemId: app.bookSlug === null ? null : pin('core'),
        // Every app of the list has a language pack: the list is made from them.
        langItemId: pin('lang') ?? '',
        title: app.isDefaultTitle ? null : app.title,
        enabled: app.state === 'on',
        updatedAt: at,
        updatedBy: ADOPT_ACTOR,
      };
    });
    const made = await repository.insert({
      manifest: {
        id,
        purpose: 'language',
        langCode: language.code,
        name: language.displayName,
        description: '',
        version: 1,
        createdAt: at,
        createdBy: ADOPT_ACTOR,
        updatedAt: at,
        updatedBy: ADOPT_ACTOR,
      },
      entries,
    });
    // Another instance made it first: keep theirs.
    if (made === 'language-taken') continue;
    if (made === 'id-taken') throw new Error(`Making the language manifest of "${language.code}" failed: the id is taken`);
    logger.info('game manifest made', { langCode: language.code, manifestId: id, games: entries.length });
  }
}
