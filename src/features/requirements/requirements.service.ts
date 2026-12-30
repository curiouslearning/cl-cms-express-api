import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { ZodError } from 'zod';
import { CodedConflictError, NotFoundError, ValidationError } from '@/shared/http/errors';
import { checkRule, overallStatus } from './requirements.check';
import { mergeRules } from './requirements.merge';
import type { RequirementsRepository, RequirementVersionRecord, ScopeKey } from './requirements.repository';
import type {
  AssetCheck,
  CheckReader,
  CheckItem,
  LibraryItemsQuery,
  CheckResult,
  LibraryItem,
  ListRef,
  LogEntry,
  RequirementList,
  RequirementSet,
  Rule,
  SavedSource,
  Scope,
  VersionSummary,
  VersionView,
} from './requirements.types';
import { parseRequirementsFile } from './requirements.validation';

/** One page of the library list, as the check reads it (the library port, D6; the type lives in requirements.types). */
export type { LibraryItemsQuery } from './requirements.types';

export interface LibraryItemsPort {
  list: (query: LibraryItemsQuery) => Promise<{ items: LibraryItem[]; total: number }>;
}

export interface RequirementsServiceDeps {
  library: LibraryItemsPort;
  /** Words: how many segments (FTM's stones) each word of a language has, by word id (wired in app.ts). */
  wordSegments: (language: string) => Promise<ReadonlyMap<string, number>>;
  languageExists: (code: string) => Promise<boolean>;
  engineExists: (slug: string) => Promise<boolean>;
  coreExists: (engineSlug: string, coreSlug: string) => Promise<boolean>;
  /** Whether an app exists, for a rule's "used by" (wired in app.ts). */
  appExists: (id: string) => Promise<boolean>;
  repository: RequirementsRepository;
  /** Built-in drafts, used for an engine until it has an active version. */
  drafts: ReadonlyMap<string, RequirementSet>;
  /** Reads the requirements file of a ZIP on disk; undefined when it has none. */
  readPackage?: (zipPath: string) => Promise<unknown>;
  generateId?: () => string;
  now?: () => Date;
}

export interface SaveInput {
  note: string;
  rules: Rule[];
  /** The latest version the editor started from (null for a first version). Checked when given (D3). */
  baseRevision?: number | null;
}

/** A requirements file imported by hand (D4), already parsed by the route. */
export type ImportInput = Pick<SaveInput, 'note' | 'rules'>;

/** An engine or book ZIP the content-items feature just stored (D4). */
export interface StoredPackage {
  kind: 'engine' | 'core';
  engineSlug: string;
  /** The book, for a `core` upload. */
  bookSlug: string;
  zipPath: string;
  uploadedBy: string;
}

/**
 * What became of an engine or book ZIP's requirements file: none in the ZIP; saved as a version; unchanged (it equals
 * the version named); invalid (why); or an error while saving it (why).
 */
export type PackageOutcome =
  | { outcome: 'none' }
  | { outcome: 'saved' | 'unchanged'; revision: number }
  | { outcome: 'invalid' | 'error'; message: string };

export interface ImportResult {
  version: VersionView;
  /** False when the file's rules equal one of the list's versions (`version`), so nothing was saved. */
  created: boolean;
}

export interface RequirementsService {
  /** The list in use for an engine or a book. */
  get: (scope: Scope) => Promise<RequirementList>;
  versions: (scope: Scope) => Promise<VersionSummary[]>;
  version: (scope: Scope, revision: number) => Promise<VersionView>;
  /** Saves the list as the next version. Admins only (D3); the route checks the role. */
  save: (scope: Scope, input: SaveInput, savedBy: string) => Promise<VersionView>;
  activate: (scope: Scope, revision: number, activatedBy: string) => Promise<VersionView>;
  log: (scope: Scope) => Promise<LogEntry[]>;
  check: (scope: Scope, languageCode: string) => Promise<CheckResult>;
  /**
   * The same check with every rule's matched items (id and key), for other features (CLT-130). Given a library already
   * read for the language, it lists and counts stones from that instead of reading again. Stores nothing.
   */
  checkAssets: (scope: Scope, languageCode: string, reader?: CheckReader) => Promise<AssetCheck>;
  /** Checks an unsaved list in place of the scope's own; stores nothing (D6). */
  dryRun: (scope: Scope, languageCode: string, rules: Rule[]) => Promise<CheckResult>;
  /** Imports a requirements file by hand (D4); the route parses it first. */
  importFile: (scope: Scope, file: ImportInput, importedBy: string) => Promise<ImportResult>;
  /**
   * Reads the requirements file of an engine or book ZIP while the upload is still on disk (D4, finding 7), and returns
   * what to do once the upload is recorded: save it as a version waiting for an admin. Neither step throws.
   */
  openPackage: (stored: StoredPackage) => Promise<() => Promise<PackageOutcome>>;
}

/** The library list's largest page. */
const PAGE = 200;

const keyOf = (scope: Scope): ScopeKey => ({ engineSlug: scope.engineSlug, coreSlug: scope.coreSlug ?? '' });

const describe = (scope: Scope): string =>
  scope.coreSlug === null ? `engine "${scope.engineSlug}"` : `book "${scope.coreSlug}" of engine "${scope.engineSlug}"`;

const listOf = (row: RequirementVersionRecord): RequirementList => ({
  engineSlug: row.engineSlug,
  coreSlug: row.coreSlug === '' ? null : row.coreSlug,
  revision: row.revision,
  source: row.source,
  note: row.note,
  rules: row.rules,
  savedAt: row.createdAt,
  savedBy: row.createdBy,
});

const viewOf = (row: RequirementVersionRecord, activeRevision: number | null): VersionView => ({
  engineSlug: row.engineSlug,
  coreSlug: row.coreSlug === '' ? null : row.coreSlug,
  revision: row.revision,
  note: row.note,
  rules: row.rules,
  source: row.source,
  active: row.revision === activeRevision,
  savedAt: row.createdAt,
  savedBy: row.createdBy,
});

const refOf = (list: RequirementList): ListRef => ({ revision: list.revision, source: list.source });

/** The check as the routes answer it (the CLT-129 contract): without the matched items and the rules themselves. */
const withoutMatches = ({ rules, ...result }: AssetCheck): CheckResult => ({
  ...result,
  rules: rules.map(({ matched: _matched, rule: _rule, ...checked }) => checked),
});

/** Rule keys are unique within a list. */
const checkKeys = (rules: readonly Rule[]): void => {
  const index = rules.findIndex((rule, at) => rules.findIndex((other) => other.key === rule.key) !== at);
  if (index === -1) return;
  const message = `Rule key "${rules[index]?.key ?? ''}" is used twice`;
  throw new ValidationError(message, [{ path: ['rules', index, 'key'], message }]);
};

/** Equal as JSON (stored rules and freshly parsed ones differ in object prototypes, not in content). */
const sameRules = (a: readonly Rule[], b: readonly Rule[]): boolean =>
  isDeepStrictEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));

/** A short reason: a file's first problems with where they are, or the error's message. */
const messageOf = (error: unknown): string => {
  if (error instanceof ZodError) {
    return error.issues
      .slice(0, 3)
      .map((issue) => `${issue.path.map(String).join('.')}: ${issue.message}`)
      .join('; ');
  }
  return error instanceof Error ? error.message : String(error);
};

export function createRequirementsService({
  library,
  wordSegments,
  languageExists,
  engineExists,
  coreExists,
  appExists,
  repository,
  drafts,
  readPackage = () => Promise.resolve(undefined),
  generateId = randomUUID,
  now = () => new Date(),
}: RequirementsServiceDeps): RequirementsService {
  const ensureScope = async (scope: Scope): Promise<void> => {
    if (!(await engineExists(scope.engineSlug))) throw new NotFoundError(`Unknown engine "${scope.engineSlug}"`);
    if (scope.coreSlug !== null && !(await coreExists(scope.engineSlug, scope.coreSlug))) {
      throw new NotFoundError(`Unknown book "${scope.coreSlug}" for engine "${scope.engineSlug}"`);
    }
  };

  /** A rule's "used by" is fine when it is unset, `any`, `none`, or an app that exists (finding 2). */
  const usedByExists = async (rule: Rule): Promise<boolean> => {
    const app = rule.filter.usedBy;
    if (app === undefined || app === 'any' || app === 'none') return true;
    return appExists(app);
  };

  /**
   * The refusals that need the scope or another feature, on save, import, ZIP and dry run: an empty game list (N9;
   * a book's empty list means "no changes to the game's list") and a "used by" app that doesn't exist (finding 2).
   */
  const checkList = async (scope: Scope, rules: readonly Rule[]): Promise<void> => {
    checkKeys(rules);
    if (scope.coreSlug === null && rules.length === 0) {
      const message = "A game's list needs at least one rule";
      throw new ValidationError(message, [{ path: ['rules'], message }]);
    }
    for (const [index, rule] of rules.entries()) {
      if (!(await usedByExists(rule))) {
        const message = `Unknown app "${rule.filter.usedBy ?? ''}" in "used by"`;
        throw new ValidationError(message, [{ path: ['rules', index, 'filter', 'usedBy'], message }]);
      }
    }
  };

  const activeRevisionOf = async (key: ScopeKey): Promise<number | null> =>
    (await repository.listActivations(key))[0]?.revision ?? null;

  const activeVersion = async (scope: Scope): Promise<RequirementVersionRecord | undefined> => {
    const key = keyOf(scope);
    const revision = await activeRevisionOf(key);
    return revision === null ? undefined : repository.findVersion(key, revision);
  };

  /** The engine's list in use: its active version, else its built-in draft. */
  const engineList = async (engineSlug: string): Promise<RequirementList | undefined> => {
    const active = await activeVersion({ engineSlug, coreSlug: null });
    if (active) return listOf(active);
    const draft = drafts.get(engineSlug);
    return (
      draft && {
        engineSlug,
        coreSlug: null,
        revision: null,
        source: 'built-in',
        note: draft.note,
        rules: draft.rules,
        savedAt: null,
        savedBy: null,
      }
    );
  };

  /**
   * D3: a list's first version activates itself, and only the first, as with schema versions (finding 5). So a save
   * on top of a ZIP's version that nobody activated waits for an admin too. PIN A6: package versions never do (see
   * importInto). Returns the active revision, or null when none is.
   */
  const activateIfFirst = async (key: ScopeKey, row: RequirementVersionRecord, by: string): Promise<number | null> => {
    const current = await activeRevisionOf(key);
    if (current !== null || row.revision !== 1) return current;
    await repository.insertActivation({
      id: generateId(),
      ...key,
      versionId: row.id,
      revision: row.revision,
      previousRevision: null,
      activatedAt: now(),
      activatedBy: by,
    });
    return row.revision;
  };

  const saveVersion = (scope: Scope, note: string, rules: Rule[], by: string, source: SavedSource) => {
    checkKeys(rules);
    return repository.insertNext({ id: generateId(), ...keyOf(scope), note, rules, source, createdAt: now(), createdBy: by });
  };

  /**
   * Saves an imported list, unless its rules equal one of the list's versions: any version, not just the latest, so
   * builds that alternate don't pile up copies (#13, finding 12). PIN: the spec compares a stored fingerprint instead.
   */
  const importInto = async (scope: Scope, note: string, rules: Rule[], by: string, source: SavedSource): Promise<ImportResult> => {
    const key = keyOf(scope);
    const versions = await repository.listVersions(key);
    const active = await activeRevisionOf(key);
    // PIN: "the same" means the same rules in the same order; the note doesn't count.
    const same = versions.find((version) => sameRules(version.rules, rules));
    if (same) return { version: viewOf(same, active), created: false };
    const row = await saveVersion(scope, note, rules, by, source);
    // PIN A6: a version from a package waits for an admin, even a list's first; one imported by hand is like a save.
    const activeNow = source === 'package' ? active : await activateIfFirst(key, row, by);
    return { version: viewOf(row, activeNow), created: true };
  };

  /** Every library item that matches the rule's type and filter, read page by page (from `reader` when given). */
  const itemsFor = async (rule: Rule, language: string, reader?: CheckReader): Promise<LibraryItem[]> => {
    const source = reader ?? library;
    const page = (offset: number) =>
      source.list({
        language,
        type: rule.assetType,
        ...(rule.filter.tag === undefined ? {} : { tag: rule.filter.tag }),
        ...(rule.filter.usedBy === undefined ? {} : { usedBy: rule.filter.usedBy }),
        sort: 'text',
        limit: PAGE,
        offset,
      });
    const first = await page(0);
    const offsets: number[] = [];
    for (let offset = PAGE; offset < first.total; offset += PAGE) offsets.push(offset);
    const rest = await Promise.all(offsets.map(page));
    return [first, ...rest].flatMap(({ items }) => items);
  };

  /** Checks a language against an engine's list, with a book's list on top (D2); each rule keeps its matched items. */
  const run = async (
    scope: Scope,
    languageCode: string,
    engine: (ListRef & { rules: Rule[] }) | undefined,
    core: (ListRef & { rules: Rule[] }) | undefined,
    reader?: CheckReader,
  ): Promise<AssetCheck> => {
    // An unknown language is an error even when there is nothing to check (finding 15).
    if (!(await languageExists(languageCode))) throw new NotFoundError(`Unknown language "${languageCode}"`);
    // No list in use is the normal state for most games: an answer, not an error (finding 15).
    if (!engine && !core) {
      return { ...scope, languageCode, engineList: null, coreList: null, status: 'no-requirements', rules: [] };
    }
    const merged = mergeRules(engine?.rules ?? [], core?.rules ?? []);
    // Words' stones are read once per check, and only when a rule counts them.
    const counted = merged.some(({ rule }) => rule.validations.some((validation) => validation.type === 'maxStones'));
    const stones: ReadonlyMap<string, number> = counted ? (reader?.wordSegments() ?? (await wordSegments(languageCode))) : new Map();
    const rules = await Promise.all(
      merged.map(async ({ rule, origin, replaces }): Promise<AssetCheck['rules'][number]> => {
        // Finding 2: an app deleted since the list was saved matches nothing, and the rule says why, instead of the
        // library refusing the whole check for everyone.
        if (!(await usedByExists(rule))) {
          const note = `App "${rule.filter.usedBy ?? ''}" in "used by" no longer exists, so no item matches`;
          return { ...checkRule(rule, []), origin, replaces, note, matched: [], rule };
        }
        const found = await itemsFor(rule, languageCode, reader);
        const items = found.map(
          (item): CheckItem => ({ ...item, segments: rule.assetType === 'word' ? (stones.get(item.id) ?? 0) : null }),
        );
        return { ...checkRule(rule, items), origin, replaces, note: null, matched: found.map(({ id, key }) => ({ id, key })), rule };
      }),
    );
    return {
      ...scope,
      languageCode,
      engineList: engine ? { revision: engine.revision, source: engine.source } : null,
      coreList: core ? { revision: core.revision, source: core.source } : null,
      status: overallStatus(rules),
      rules,
    };
  };

  /** The scope's lists in use, checked in one language, with each rule's matched items. */
  const checkScope = async (scope: Scope, languageCode: string, reader?: CheckReader): Promise<AssetCheck> => {
    await ensureScope(scope);
    const engine = await engineList(scope.engineSlug);
    const core = scope.coreSlug === null ? undefined : await activeVersion(scope);
    return run(
      scope,
      languageCode,
      engine && { ...refOf(engine), rules: engine.rules },
      core && { ...refOf(listOf(core)), rules: core.rules },
      reader,
    );
  };

  return {
    get: async (scope) => {
      await ensureScope(scope);
      const core = scope.coreSlug === null ? undefined : await activeVersion(scope);
      const list = scope.coreSlug === null ? await engineList(scope.engineSlug) : core && listOf(core);
      if (!list) throw new NotFoundError(`No requirements for ${describe(scope)}`);
      return list;
    },

    versions: async (scope) => {
      await ensureScope(scope);
      const key = keyOf(scope);
      const [rows, active] = await Promise.all([repository.listVersions(key), activeRevisionOf(key)]);
      return rows.map((row) => {
        const { rules, ...summary } = viewOf(row, active);
        return { ...summary, ruleCount: rules.length };
      });
    },

    version: async (scope, revision) => {
      await ensureScope(scope);
      const key = keyOf(scope);
      const row = await repository.findVersion(key, revision);
      if (!row) throw new NotFoundError(`No version ${String(revision)} for ${describe(scope)}`);
      return viewOf(row, await activeRevisionOf(key));
    },

    save: async (scope, { note, rules, baseRevision }, savedBy) => {
      await ensureScope(scope);
      await checkList(scope, rules);
      const key = keyOf(scope);
      if (baseRevision !== undefined) {
        const latest = (await repository.listVersions(key))[0]?.revision ?? null;
        if (latest !== baseRevision) {
          throw new CodedConflictError(
            'REQUIREMENTS_REVISION_CONFLICT',
            `The list changed since you started (its latest version is now ${latest === null ? 'none' : String(latest)}); reload and try again`,
            { latestRevision: latest },
          );
        }
      }
      const row = await saveVersion(scope, note, rules, savedBy, 'admin');
      return viewOf(row, await activateIfFirst(key, row, savedBy));
    },

    activate: async (scope, revision, activatedBy) => {
      await ensureScope(scope);
      const key = keyOf(scope);
      const row = await repository.findVersion(key, revision);
      if (!row) throw new NotFoundError(`No version ${String(revision)} for ${describe(scope)}`);
      const current = await activeRevisionOf(key);
      // Activating the active version again changes nothing and logs nothing.
      if (current !== revision) {
        await repository.insertActivation({
          id: generateId(),
          ...key,
          versionId: row.id,
          revision,
          previousRevision: current,
          activatedAt: now(),
          activatedBy,
        });
      }
      return viewOf(row, revision);
    },

    log: async (scope) => {
      await ensureScope(scope);
      const key = keyOf(scope);
      const [rows, activations] = await Promise.all([repository.listVersions(key), repository.listActivations(key)]);
      const entries: LogEntry[] = [
        ...rows.map(
          (row): LogEntry => ({
            action: 'saved',
            at: row.createdAt,
            by: row.createdBy,
            revision: row.revision,
            source: row.source,
            note: row.note,
          }),
        ),
        ...activations.map(
          (activation): LogEntry => ({
            action: 'activated',
            at: activation.activatedAt,
            by: activation.activatedBy,
            revision: activation.revision,
            previousRevision: activation.previousRevision,
          }),
        ),
      ];
      // Newest first; at the same instant, an activation follows the save it activates.
      const rank = (entry: LogEntry) => (entry.action === 'activated' ? 0 : 1);
      return entries.sort((a, b) => b.at.getTime() - a.at.getTime() || rank(a) - rank(b));
    },

    check: async (scope, languageCode) => withoutMatches(await checkScope(scope, languageCode)),

    checkAssets: checkScope,

    dryRun: async (scope, languageCode, rules) => {
      await ensureScope(scope);
      await checkList(scope, rules);
      const unsaved = { revision: null, source: 'dry-run' as const, rules };
      if (scope.coreSlug === null) return withoutMatches(await run(scope, languageCode, unsaved, undefined));
      const engine = await engineList(scope.engineSlug);
      return withoutMatches(await run(scope, languageCode, engine && { ...refOf(engine), rules: engine.rules }, unsaved));
    },

    importFile: async (scope, { note, rules }, importedBy) => {
      await ensureScope(scope);
      await checkList(scope, rules);
      return importInto(scope, note, rules, importedBy, 'import');
    },

    openPackage: async ({ kind, engineSlug, bookSlug, zipPath, uploadedBy }) => {
      const scope: Scope = { engineSlug, coreSlug: kind === 'core' ? bookSlug : null };
      const done = (outcome: PackageOutcome) => () => Promise.resolve(outcome);
      let parsed: { note: string; rules: Rule[] };
      try {
        const raw = await readPackage(zipPath);
        if (raw === undefined) return done({ outcome: 'none' });
        parsed = parseRequirementsFile(raw);
      } catch (error: unknown) {
        return done({ outcome: 'invalid', message: messageOf(error) });
      }
      const file = parsed;
      // Once the upload is recorded: checked (an app may be gone by then), then saved as a version for an admin.
      return async (): Promise<PackageOutcome> => {
        try {
          await checkList(scope, file.rules);
        } catch (error: unknown) {
          return { outcome: 'invalid', message: messageOf(error) };
        }
        try {
          const { version, created } = await importInto(scope, file.note, file.rules, uploadedBy, 'package');
          return { outcome: created ? 'saved' : 'unchanged', revision: version.revision };
        } catch (error: unknown) {
          return { outcome: 'error', message: messageOf(error) };
        }
      };
    },
  };
}
