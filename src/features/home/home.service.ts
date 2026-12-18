import type { LanguageApp, LanguageAppList } from '@/features/language-apps';
import type { LanguageAssetSet } from '@/features/language-assets';
import type { LibrarySummary, UiTextsService } from '@/features/library';
import type { LiveRevision, RevisionsService } from '@/features/revisions';
import type { V2LanguageFile } from '@/features/v2-format';
import { GAME_ASSET_TYPES } from '@/shared/data/asset-registry';
import { compareText } from '@/shared/data/collation';
import { AppError } from '@/shared/http/errors';
import { errorFields, type Logger } from '@/shared/http/logging';
import type { HomeAppProblem, HomeCheckCounts, HomeLanguagePart, HomeLanguageStatus, HomePublish, HomeShortCheck, HomeSummary } from './home.types';

/** A language's app list as the summary reads it (the spec 029 list fits). */
export interface HomeAppList {
  langCode: LanguageAppList['langCode'];
  apps: readonly Pick<LanguageApp, 'appId' | 'title' | 'state' | 'problems' | 'visible'>[];
}

/** Read-only ports of other features (wired in src/app.ts); each is the service the feature's own page reads. */
export interface HomeDeps<L extends HomeAppList = HomeAppList> {
  /** Every language with its status. */
  languages: () => Promise<readonly { code: string; displayName: string; status: HomeLanguageStatus }[]>;
  /** `GET /api/library/summary`'s counts for one language. */
  librarySummary: (code: string) => Promise<Pick<LibrarySummary, 'counts'>>;
  /** `GET /api/ui-texts/audit`. */
  uiTextAudit: UiTextsService['audit'];
  /** Several languages' app lists, in the given order (the builder's `buildAll`). */
  appLists: (codes: readonly string[]) => Promise<L[]>;
  /** The checks of a list's visible apps (language assets' `forList`). */
  checks: (list: L) => Promise<Pick<LanguageAssetSet, 'apps'>>;
  /** `GET /api/revisions/live`. */
  publishStatus: () => Promise<LiveRevision>;
  /** `GET /api/revisions/preview`. */
  preview: RevisionsService['preview'];
  /** Where a language that could not be read is reported (the page itself is still answered). */
  logger: Pick<Logger, 'error'>;
  /** The stored files of one revision, with their JSON. */
  revisionFiles: (number: number) => Promise<readonly { path: string; json?: unknown }[]>;
}

export interface HomeService {
  /** Everything the Home page shows, in one read (issue #111). Writes nothing. */
  summary: () => Promise<HomeSummary>;
}

/** What a short check says when its language's checks could not run at all (the error itself is logged). */
export const CHECKS_FAILED_MESSAGE = 'The library check of this language could not run; the error is in the server log';

const LANGUAGE_FILE = /^static\/v2\/languages\/[^/]+\.json$/;

const noChecks = (): HomeCheckCounts => ({ complete: 0, warnings: 0, blocking: 0, noRequirements: 0, checkFailed: 0 });
const CHECK_COUNT = {
  complete: 'complete',
  warnings: 'warnings',
  blocking: 'blocking',
  'no-requirements': 'noRequirements',
  'check-failed': 'checkFailed',
} as const satisfies Record<string, keyof HomeCheckCounts>;

export function createHomeService<L extends HomeAppList>(deps: HomeDeps<L>): HomeService {
  /** The number of apps in each language file of the live revision. */
  const publishedApps = async (live: number | null): Promise<Map<string, number>> => {
    if (live === null) return new Map();
    const files = await deps.revisionFiles(live);
    return new Map(
      files
        .filter((file) => LANGUAGE_FILE.test(file.path))
        .map((file) => {
          const { langCode, apps } = file.json as Pick<V2LanguageFile, 'langCode' | 'apps'>;
          return [langCode, apps.length] as const;
        }),
    );
  };

  /**
   * The preview, or the client error that kept it from answering (the documented 422 `V2_INVALID_FILE`), as
   * `revisions_get_status` does. A server-side error (5xx, an `AppError` or not) fails the summary.
   */
  const pending = async (): Promise<Pick<HomePublish, 'pending' | 'pendingError'>> => {
    try {
      const { comparedTo, summary, anythingToPublish, changes } = await deps.preview();
      return {
        pending: {
          comparedTo,
          summary,
          anythingToPublish,
          changes: changes.map(({ langCode, change, reason, apps }) => ({ langCode, change, reason, apps: apps.length })),
        },
        pendingError: null,
      };
    } catch (error: unknown) {
      if (error instanceof AppError && error.status < 500) return { pending: null, pendingError: { code: error.code, message: error.message } };
      throw error;
    }
  };

  return {
    summary: async () => {
      const all = await deps.languages();
      const counts = { draft: 0, active: 0, retired: 0 };
      for (const language of all) counts[language.status] += 1;
      // Retired languages are hidden from pickers (R-07) and left out of the audit: counted, nothing more.
      const listed = all.filter((language) => language.status !== 'retired').sort((a, b) => compareText(a.code, b.code));
      const codes = listed.map((language) => language.code);

      const [status, audit, lists, next] = await Promise.all([deps.publishStatus(), deps.uiTextAudit(), deps.appLists(codes), pending()]);
      const published = await publishedApps(status.live?.number ?? null);
      /** One part of one language, or undefined (logged) when it throws: one bad language never fails the page. */
      const attempt = async <T>(langCode: string, part: HomeLanguagePart, read: () => Promise<T>): Promise<T | undefined> => {
        try {
          return await read();
        } catch (error: unknown) {
          deps.logger.error('a part of a language could not be read for the Home summary', { langCode, part, ...errorFields(error, true) });
          return undefined;
        }
      };
      // One language at a time, as Publish's snapshot does, so the library reads don't all take a connection at once.
      const libraries: (Pick<LibrarySummary, 'counts'> | undefined)[] = [];
      const checked: (Pick<LanguageAssetSet, 'apps'> | undefined)[] = [];
      for (const [index, code] of codes.entries()) {
        libraries.push(await attempt(code, 'library', () => deps.librarySummary(code)));
        const list = lists[index];
        checked.push(list === undefined ? { apps: [] } : await attempt(code, 'checks', () => deps.checks(list)));
      }
      const auditOf = new Map(audit.languages.map((entry) => [entry.languageCode, entry]));

      const appProblems: HomeAppProblem[] = [];
      const shortChecks: HomeShortCheck[] = [];
      const languages = listed.map((language, index) => {
        const list = lists[index];
        const library = libraries[index]?.counts;
        const apps = list?.apps ?? [];
        const answered = checked[index];
        // Checks that could not run at all: each visible app counts as a check that failed, with the fixed message.
        const checks =
          answered?.apps ??
          apps
            .filter((app) => app.visible)
            .map((app) => ({ appId: app.appId, title: app.title, status: 'check-failed' as const, message: CHECKS_FAILED_MESSAGE }));
        const failed: HomeLanguagePart[] = [...(library === undefined ? ['library' as const] : []), ...(answered === undefined ? ['checks' as const] : [])];
        // The preview's rule (DEVSPEC 25.3): an app switched on in an Active language that has a problem.
        if (language.status === 'active') {
          for (const app of apps) {
            if (app.state === 'on' && app.problems.length > 0) {
              appProblems.push({ langCode: language.code, appId: app.appId, title: app.title, problems: app.problems });
            }
          }
        }
        const checkCounts = noChecks();
        for (const check of checks) {
          checkCounts[CHECK_COUNT[check.status]] += 1;
          if (check.status === 'blocking' || check.status === 'check-failed') {
            shortChecks.push({ langCode: language.code, appId: check.appId, title: check.title, status: check.status, message: check.message });
          }
        }
        const uiText = auditOf.get(language.code);
        return {
          code: language.code,
          displayName: language.displayName,
          status: language.status,
          library:
            library === undefined
              ? null
              : {
                  items: GAME_ASSET_TYPES.reduce((sum, type) => sum + library[type].total, 0),
                  missingAudio: GAME_ASSET_TYPES.reduce((sum, type) => sum + library[type].missingAudio, 0),
                },
          uiText: uiText === undefined ? null : { total: audit.total, ...uiText.counts },
          apps: { published: published.get(language.code) ?? 0, total: apps.filter((app) => app.state !== 'removed').length },
          checks: checkCounts,
          failed,
        };
      });

      const live = status.live;
      return {
        counts: {
          languages: counts,
          missingAudio: languages.reduce((sum, language) => sum + (language.library?.missingAudio ?? 0), 0),
          uiTextNotApproved: audit.languages.reduce((sum, { counts: c }) => sum + c.missing + c.draft + c.outOfDate, 0),
          appsThatCannotPublish: appProblems.length,
        },
        attention: {
          appProblems,
          shortChecks,
          uiText: audit.languages
            .filter(({ counts: c }) => c.missing > 0 || c.outOfDate > 0)
            .map(({ languageCode, displayName, counts: c }) => ({ langCode: languageCode, displayName, missing: c.missing, outOfDate: c.outOfDate })),
        },
        publish: {
          live:
            live === null
              ? null
              : { number: live.number, publishedAt: live.finishedAt, publishedBy: live.startedBy, rollbackOf: live.rollbackOf, summary: live.summary },
          running: status.running === null ? null : { number: status.running.number, startedBy: status.running.startedBy, startedAt: status.running.startedAt },
          ...next,
        },
        languages,
      };
    },
  };
}
