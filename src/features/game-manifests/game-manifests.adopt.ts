import { randomUUID } from 'node:crypto';
import { assembleLanguageApps, type LanguageAppsInputs } from '@/features/language-apps';
import type { Logger } from '@/shared/http/logging';
import type { GameManifestEntryRecord, GameManifestRecord, GameManifestsRepository } from './game-manifests.repository';

/** Who made the language manifests of the change-over. */
export const ADOPT_ACTOR = 'system';

/**
 * The one-time rebuild of pull request 2 of #121 (T042), by its step name. Pull request 1 made the language manifests
 * at its first start and kept nothing in step; at pull request 2's first start every language manifest nobody has
 * edited is rebuilt from the app list of that moment, then this step is recorded so no later start rebuilds again.
 */
export const REFRESH_UNTOUCHED_STEP = '121-refresh-untouched-language-manifests';

/** A language manifest nobody has edited: as the start-up step (or a language's create) made it. */
const untouched = (manifest: GameManifestRecord): boolean =>
  manifest.purpose === 'language' && manifest.version === 1 && manifest.createdBy === ADOPT_ACTOR;

/** The games of a language manifest made from the language's app list (the change-over's rule, Story 1). */
function entriesFromAppList(inputs: LanguageAppsInputs, langCode: string, manifestId: string, at: Date): GameManifestEntryRecord[] {
  const apps = assembleLanguageApps(inputs, langCode).apps.filter((app) => app.state !== 'removed');
  return apps.map((app, index) => {
    const pin = (kind: string): string | null => app.packs.find((pack) => pack.kind === kind)?.id ?? null;
    return {
      manifestId,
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
}

export interface EnsureLanguageManifestsDeps {
  repository: Pick<GameManifestsRepository, 'findAll' | 'insert' | 'write' | 'stepDone' | 'recordStep'>;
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
 *
 * Once per database (T042, {@link REFRESH_UNTOUCHED_STEP}): the language manifests that existed before this start and
 * nobody has edited (version 1, made by `system`) are rebuilt from today's app list by the same rule (same id, version
 * 1, by `system`); then the step is recorded. A crash before the record repeats the rebuild at the next start, which
 * gives the same lists. Manifests made later (a new language, this start's own) are never rebuilt.
 *
 * #122: the manifests the change-over makes are in Production; once the step is recorded, a missing language manifest
 * (a new language whose create failed to make it) is made in Development, as a read of the language would make it.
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
  const [all, existing, refreshed] = await Promise.all([languages(), repository.findAll({ purpose: 'language' }), repository.stepDone(REFRESH_UNTOUCHED_STEP)]);
  const having = new Set(existing.map((manifest) => manifest.langCode));
  const missing = all.filter((language) => !having.has(language.code));
  const stale = refreshed ? [] : existing.filter(untouched);
  if (missing.length > 0 || stale.length > 0) {
    const inputs = await slots([...missing.map((language) => language.code), ...stale.map((manifest) => manifest.langCode)]);
    for (const language of missing) {
      const id = newId();
      const at = now();
      const entries = entriesFromAppList(inputs, language.code, id, at);
      const made = await repository.insert({
        manifest: {
          id,
          purpose: 'language',
          // #122: the change-over (before its step is recorded) keeps what the language ships today, so its manifest is
          // published as before. Later, a missing one is a new language whose create failed to make it: it starts in
          // Development, as when a read makes it first (review L3).
          state: refreshed ? 'development' : 'production',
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
    const rebuilt = new Set<string>();
    for (const manifest of stale) {
      const at = now();
      const entries = entriesFromAppList(inputs, manifest.langCode, manifest.id, at);
      // Checked again under the manifest's lock: an editor's change since the read keeps the manifest as it is.
      await repository.write(manifest.id, (current) => {
        if (!untouched(current.manifest)) return Promise.resolve(undefined);
        rebuilt.add(manifest.id);
        return Promise.resolve({ manifest: { ...current.manifest, updatedAt: at, updatedBy: ADOPT_ACTOR }, entries });
      });
      if (rebuilt.has(manifest.id)) logger.info('game manifest rebuilt', { langCode: manifest.langCode, manifestId: manifest.id, games: entries.length });
    }
  }
  if (!refreshed) await repository.recordStep(REFRESH_UNTOUCHED_STEP, now());
}
