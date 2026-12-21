import type { AppProblem } from '@/features/language-apps';

// Public types of the Home page summary (issue #111): what `GET /api/home/summary` answers. A read model: nothing here
// is stored.

/** The language statuses the CMS knows (R-07). */
export type HomeLanguageStatus = 'draft' | 'active' | 'retired';

/** The four numbers at the top of the Home page. */
export interface HomeCounts {
  languages: Record<HomeLanguageStatus, number>;
  /** Library items (the five game types) without a recording, over the languages that are not retired. */
  missingAudio: number;
  /** UI text strings missing, draft or out of date, over the UI text audit's languages. */
  uiTextNotApproved: number;
  /** Apps switched on in an Active language that have at least one problem (the preview's rule). */
  appsThatCannotPublish: number;
}

/** An app switched on in an Active language that cannot be published, and why. */
export interface HomeAppProblem {
  langCode: string;
  appId: string;
  title: string;
  problems: AppProblem[];
}

/** A visible app whose library check is short (`blocking`) or could not run (`check-failed`). */
export interface HomeShortCheck {
  langCode: string;
  appId: string;
  title: string;
  status: 'blocking' | 'check-failed';
  /** Why the check could not run; null otherwise. */
  message: string | null;
}

/** A language with UI text strings missing or out of date. */
export interface HomeUiTextGap {
  langCode: string;
  displayName: string;
  missing: number;
  outOfDate: number;
}

export interface HomeAttention {
  appProblems: HomeAppProblem[];
  shortChecks: HomeShortCheck[];
  uiText: HomeUiTextGap[];
}

/** The live revision as the publish card shows it. */
export interface HomeLiveRevision {
  number: number;
  /** When the Publish (or rollback) finished. */
  publishedAt: string | null;
  /** The email of the person who started it, as `GET /api/revisions/live` gives it. */
  publishedBy: string;
  rollbackOf: number | null;
  summary: { languageCount: number; appCount: number } | null;
}

export interface HomeRunningPublish {
  number: number;
  startedBy: string;
  startedAt: string;
}

/** One language a Publish now would add, drop or change, with the number of its app changes. */
export interface HomePendingChange {
  langCode: string;
  change: 'added' | 'dropped' | 'changed';
  reason: 'not-active' | 'no-visible-apps' | 'deleted' | 'manifest-in-development' | null;
  apps: number;
}

export interface HomePending {
  comparedTo: { number: number; rollbackOf: number | null } | null;
  summary: { languageCount: number; appCount: number };
  anythingToPublish: boolean;
  changes: HomePendingChange[];
}

export interface HomePublish {
  live: HomeLiveRevision | null;
  running: HomeRunningPublish | null;
  /** Null when the preview failed with an API error; `pendingError` says why. */
  pending: HomePending | null;
  pendingError: { code: string; message: string } | null;
}

/** The number of a language's visible apps' checks in each status. */
export interface HomeCheckCounts {
  complete: number;
  warnings: number;
  blocking: number;
  noRequirements: number;
  checkFailed: number;
}

/** A part of a language's row that could not be read (the error is in the server log). */
export type HomeLanguagePart = 'library' | 'checks';

/** One row of the language readiness table. */
export interface HomeLanguageReadiness {
  code: string;
  displayName: string;
  status: HomeLanguageStatus;
  /** Null when the language's library summary could not be read (`failed` names `library`). */
  library: { items: number; missingAudio: number } | null;
  /** Null for any language the UI text audit leaves out: among the listed languages, English (the source). */
  uiText: { total: number; approved: number; draft: number; missing: number; outOfDate: number } | null;
  /** `published`: apps in the language's file of the live revision; `total`: its apps that are not removed. */
  apps: { published: number; total: number };
  /** When `failed` names `checks`, the visible apps are counted as `checkFailed`. */
  checks: HomeCheckCounts;
  /** The parts that could not be read; empty when everything was. */
  failed: HomeLanguagePart[];
}

/** `GET /api/home/summary`. */
export interface HomeSummary {
  counts: HomeCounts;
  attention: HomeAttention;
  publish: HomePublish;
  languages: HomeLanguageReadiness[];
}
