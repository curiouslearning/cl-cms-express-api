import { appsFixtures } from './apps.fixtures';
import {
  blockingContentsOf,
  byAppName,
  byCodeUnits,
  byContentName,
  byRevisionDesc,
  byUsage,
  contentVersionSummaryOf,
  summaryOf,
  versionSummaryOf,
  type AppContentDraftRecord,
  type AppContentRecord,
  type AppContentReferenceRecord,
  type AppContentVersionRecord,
  type AppRecord,
  type AppSchemaActivationRecord,
  type AppSchemaVersionRecord,
  type AppsRepository,
  type AppsSeed,
  type DraftReview,
  type NewContentDraft,
  type NewReference,
  type ReferenceTargetRecord,
  type ReferencesGone,
  type SchemaVersionWrite,
  type TargetAppRecord,
  type UsageRecord,
} from './apps.repository';
import { mirrorSchemaOf } from './apps.mirror';
import { compareVersions } from './apps.versioning';

const copy = <T>(value: T): T => structuredClone(value);


/**
 * Writes the previous release makes without this release's bookkeeping (spec 017, expand/contract), for tests: it
 * deletes a content or an app row alone, leaving their versions behind (what the start-up sweep removes).
 */
export interface PreviousReleaseWrites {
  deleteContentRow: (id: string) => Promise<void>;
  deleteAppRow: (id: string) => Promise<void>;
}

const previousReleases = new WeakMap<AppsRepository, PreviousReleaseWrites>();

/** The previous release's writes on a mock repository (tests). */
export function mockPreviousRelease(repository: AppsRepository): PreviousReleaseWrites {
  const writes = previousReleases.get(repository);
  if (!writes) throw new Error('Not a mock apps repository');
  return writes;
}

export interface MockAppsOptions {
  /** Whether a language exists (wired to the languages mock; default: every language). */
  languageExists?: (code: string) => Promise<boolean>;
  /** Serialises work per language with the languages mock (the mock's stand-in for row locks). */
  lockLanguage?: <T>(code: string, run: () => Promise<T>) => Promise<T>;
  /** Which referenced phonics rows still exist, as keys `type:id` (phonics' `mockReferenceLocker`). Default: all. */
  lockReferenceTargets?: (targets: readonly ReferenceTargetRecord[]) => Promise<Set<string>>;
}

/**
 * In-memory apps repository over a private copy of the seed. Every check and its write run in one tick (after the
 * language check), so they are atomic with each other and with app deletes.
 */
export function createMockAppsRepository(
  seed: AppsSeed = appsFixtures(),
  { languageExists = () => Promise.resolve(true), lockLanguage = (_code, run) => run(), lockReferenceTargets }: MockAppsOptions = {},
): AppsRepository {
  const data = copy(seed);
  const apps = new Map(data.apps.map((row) => [row.id, row]));
  const contents = new Map(data.contents.map((row) => [row.id, row]));
  /** In insertion order (the Postgres `seq`). */
  let versions: AppSchemaVersionRecord[] = data.schemaVersions;
  let activations: AppSchemaActivationRecord[] = data.activations;
  /** In insertion order: the newest of a (content, schema version) is the last. */
  let contentVersions: AppContentVersionRecord[] = data.contentVersions;
  let references: AppContentReferenceRecord[] = data.references;
  /** Drafts (Git Issue #120), in insertion order: their own list, which no read of the versions looks at. */
  let drafts: AppContentDraftRecord[] = [];

  const appNameTaken = (name: string, except?: string): boolean =>
    [...apps.values()].some((app) => app.name === name && app.id !== except);
  /** Another app is linked to the engine (spec 040); null (unlinked) is never taken. */
  const engineTaken = (engineSlug: string | null, except: string): boolean =>
    engineSlug !== null && [...apps.values()].some((app) => app.engineSlug === engineSlug && app.id !== except);
  const contentKeyTaken = (row: Pick<AppContentRecord, 'appId' | 'langCode' | 'name'>, except?: string): boolean =>
    [...contents.values()].some(
      (c) => c.appId === row.appId && c.langCode === row.langCode && c.name === row.name && c.id !== except,
    );
  const contentsOf = (appId: string): AppContentRecord[] => [...contents.values()].filter((c) => c.appId === appId);
  const versionsOf = (appId: string): AppSchemaVersionRecord[] => versions.filter((v) => v.appId === appId);
  /** Contents (still existing) with a content version for this schema version. */
  const contentsWithVersion = (schemaId: string): number =>
    new Set(contentVersions.filter((v) => v.schemaId === schemaId && contents.has(v.contentId)).map((v) => v.contentId)).size;
  /** A content's live versions: the newest per schema version, newest first. */
  const liveOf = (contentId: string): AppContentVersionRecord[] => {
    const live = new Map<string, AppContentVersionRecord>();
    for (const v of contentVersions) if (v.contentId === contentId) live.set(v.schemaId, v);
    return [...live.values()].sort((a, b) => contentVersions.indexOf(b) - contentVersions.indexOf(a));
  };
  const isLive = (v: AppContentVersionRecord): boolean => liveOf(v.contentId).some((l) => l.id === v.id);
  /** Stores a version, replaces its (content, schema version)'s references, and moves the mirror when it should. */
  const storeVersion = (row: AppContentRecord, version: AppContentVersionRecord, refs: NewReference[]): void => {
    contentVersions.push(copy(version));
    references = references.filter((r) => !(r.contentId === row.id && r.schemaId === version.schemaId));
    references.push(...refs.map((r) => ({ ...copy(r), contentVersionId: version.id, contentId: row.id, schemaId: version.schemaId })));
    const active = apps.get(row.appId)?.activeSchemaId ?? null;
    const served = active !== null && liveOf(row.id).some((v) => v.schemaId === active);
    // The mirror holds the served version, else the newest live one (spec 017, FR-017).
    if (version.schemaId === active || !served) {
      row.data = copy(version.data);
      row.schemaVersion = version.schemaVersion;
    }
  };
  /** The references whose targets no longer exist (the mock's stand-in for locking them), checked under the language lock. */
  const goneReferences = async (refs: readonly NewReference[]): Promise<ReferencesGone | undefined> => {
    if (!lockReferenceTargets || refs.length === 0) return undefined;
    const found = await lockReferenceTargets(refs.map((r) => ({ type: r.refType, id: r.targetId })));
    const gone = refs.filter((r) => !found.has(`${r.refType}:${r.targetId}`));
    return gone.length === 0 ? undefined : { referencesGone: gone.map((r) => ({ path: r.path, refType: r.refType, targetId: r.targetId })) };
  };
  /** Stores a pending draft; an earlier pending draft of the same content and schema version is superseded. */
  const storeDraft = (draft: NewContentDraft): AppContentDraftRecord => {
    for (const d of drafts) {
      if (d.contentId === draft.contentId && d.schemaId === draft.schemaId && d.status === 'pending') d.status = 'superseded';
    }
    const stored: AppContentDraftRecord = { ...copy(draft), status: 'pending', reviewedBy: null, reviewedAt: null };
    drafts.push(stored);
    return copy(stored);
  };
  /** The content's draft by id, if it is pending; otherwise the outcome that says why not. */
  const pendingDraft = (contentId: string, draftId: string): AppContentDraftRecord | 'not-found' | 'not-pending' => {
    const draft = drafts.find((d) => d.contentId === contentId && d.id === draftId);
    if (!draft) return 'not-found';
    return draft.status === 'pending' ? draft : 'not-pending';
  };
  /** A pending draft of a proposed document (a token's create, Git Issue #120): no content row. */
  const isProposalPending = (d: AppContentDraftRecord): boolean => d.status === 'pending' && d.name !== null && !contents.has(d.contentId);
  const review = (draft: AppContentDraftRecord, status: 'accepted' | 'discarded', { by, at }: DraftReview): void => {
    Object.assign(draft, { status, reviewedBy: by, reviewedAt: new Date(at) });
  };
  const matches = (targets: readonly ReferenceTargetRecord[]) => (r: AppContentReferenceRecord): boolean =>
    targets.some((t) => t.type === r.refType && t.id === r.targetId);

  const repository: AppsRepository = {
    listApps: () => Promise.resolve(copy([...apps.values()]).sort(byAppName)),
    contentCounts: () => {
      const counts = new Map<string, number>();
      for (const c of contents.values()) counts.set(c.appId, (counts.get(c.appId) ?? 0) + 1);
      return Promise.resolve(counts);
    },
    findApp: (id) => Promise.resolve(copy(apps.get(id))),
    insertApp: (row: AppRecord, first) => {
      if (apps.has(row.id) || appNameTaken(row.name)) return Promise.resolve('taken');
      if (engineTaken(row.engineSlug, row.id)) return Promise.resolve('engine-taken');
      // A version id in use is refused like Postgres's primary key: neither the app nor the version is stored.
      if (first && versions.some((v) => v.id === first.version.id)) return Promise.resolve('taken');
      apps.set(row.id, copy(row));
      // In the same tick (the mock's insertSchemaVersion writes synchronously): nothing runs in between.
      if (first) void repository.insertSchemaVersion({ ...first.version, appId: row.id }, null, first);
      return Promise.resolve(copy(apps.get(row.id) ?? row));
    },
    updateApp: (id, patch) => {
      const row = apps.get(id);
      if (!row) return Promise.resolve('not-found');
      if (patch.name !== undefined && appNameTaken(patch.name, id)) return Promise.resolve('taken');
      if (patch.engineSlug !== undefined && engineTaken(patch.engineSlug, id)) return Promise.resolve('engine-taken');
      Object.assign(row, copy(patch));
      return Promise.resolve(copy(row));
    },
    updateAppWithVersion: async (id, patch, version) => {
      const current = apps.get(id);
      if (!current) return 'not-found';
      // Postgres writes both in one transaction; the mock puts everything back when the change is refused.
      const saved = { app: copy(current), versions: [...versions], activations: [...activations] };
      if (version) {
        const write = await repository.insertSchemaVersion(version.row, version.baseRevision, version.options);
        if (write.outcome === 'not-found') return 'not-found';
        if (write.outcome !== 'inserted') return write;
      }
      const changed = await repository.updateApp(id, patch);
      if (typeof changed === 'string') {
        apps.set(id, saved.app);
        versions = saved.versions;
        activations = saved.activations;
      }
      return changed;
    },
    findAppByEngine: (engineSlug) => {
      const row = [...apps.values()].find((a) => a.engineSlug === engineSlug);
      return Promise.resolve(row && copy(row));
    },
    deleteApp: (id) => {
      const row = apps.get(id);
      if (!row) return Promise.resolve('not-found');
      if (contentsOf(id).length > 0) return Promise.resolve('in-use');
      apps.delete(id);
      versions = versions.filter((v) => v.appId !== id);
      activations = activations.filter((a) => a.appId !== id);
      // Its proposed documents (Git Issue #120): a proposal never blocks a person.
      drafts = drafts.filter((d) => d.appId !== id);
      return Promise.resolve(copy(row));
    },

    listSchemaVersions: (appId) => {
      const app = apps.get(appId);
      const own = versionsOf(appId);
      const latest = Math.max(0, ...own.map((v) => v.revision));
      const total = contentsOf(appId).length;
      return Promise.resolve(
        own
          .map((v) => {
            const contentCount = contentsWithVersion(v.id);
            return {
              ...copy(versionSummaryOf(v)),
              active: app?.activeSchemaId === v.id,
              latest: v.revision === latest,
              contentCount,
              missingContentCount: total - contentCount,
            };
          })
          .sort(byRevisionDesc),
      );
    },
    findSchemaVersion: (appId, revision) => Promise.resolve(copy(versions.find((v) => v.appId === appId && v.revision === revision))),
    findSchemaVersionById: (id) => Promise.resolve(copy(versions.find((v) => v.id === id))),
    insertSchemaVersion: (row, baseRevision, { activationId, schemaFetchedAt = null }) => {
      const app = apps.get(row.appId);
      const write = ((): SchemaVersionWrite => {
        if (!app) return { outcome: 'not-found' };
        const own = versionsOf(row.appId);
        const latest = own.reduce<AppSchemaVersionRecord | undefined>((a, v) => (a === undefined || v.revision > a.revision ? v : a), undefined);
        if ((latest?.revision ?? null) !== baseRevision) return { outcome: 'conflict', latestRevision: latest?.revision ?? null };
        const taken = own.find((v) => v.schemaVersion === row.schemaVersion);
        if (taken) return { outcome: 'version-taken', revision: taken.revision };
        if (latest && compareVersions(row.schemaVersion, latest.schemaVersion) <= 0) {
          return { outcome: 'version-not-greater', latestSchemaVersion: latest.schemaVersion };
        }
        const version: AppSchemaVersionRecord = { ...copy(row), revision: (latest?.revision ?? 0) + 1 };
        versions.push(version);
        const first = latest === undefined;
        if (first) {
          Object.assign(app, {
            activeSchemaId: version.id,
            schema: mirrorSchemaOf(version.compiled),
            schemaVersion: version.schemaVersion,
            schemaFetchedAt,
            updatedAt: version.createdAt,
          });
          activations.push({
            id: activationId,
            appId: version.appId,
            schemaId: version.id,
            revision: version.revision,
            previousSchemaId: null,
            activatedAt: version.createdAt,
            activatedBy: version.createdBy,
          });
        }
        return { outcome: 'inserted', version: copy(version), activated: first };
      })();
      return Promise.resolve(write);
    },
    readiness: (appId, schemaId) =>
      Promise.resolve(blockingContentsOf(contentsOf(appId), new Set(contentsOf(appId).filter((c) => liveOf(c.id).some((v) => v.schemaId === schemaId)).map((c) => c.id)))),
    activateSchemaVersion: (appId, schemaId, { activationId, by, at, schemaFetchedAt }) => {
      const app = apps.get(appId);
      const target = versions.find((v) => v.id === schemaId && v.appId === appId);
      if (!app || !target) return Promise.resolve({ outcome: 'not-found' });
      if (app.activeSchemaId === schemaId) return Promise.resolve({ outcome: 'already-active' });
      const own = contentsOf(appId);
      const live = new Map(own.flatMap((c) => {
        const v = liveOf(c.id).find((l) => l.schemaId === schemaId);
        return v ? [[c.id, v] as const] : [];
      }));
      const blocking = blockingContentsOf(own, new Set(live.keys()));
      if (blocking.length > 0) return Promise.resolve({ outcome: 'blocked', blocking });
      const activation: AppSchemaActivationRecord = {
        id: activationId,
        appId,
        schemaId,
        revision: target.revision,
        previousSchemaId: app.activeSchemaId,
        activatedAt: at,
        activatedBy: by,
      };
      Object.assign(app, {
        activeSchemaId: schemaId,
        schema: mirrorSchemaOf(target.compiled),
        schemaVersion: target.schemaVersion,
        schemaFetchedAt,
        updatedAt: at,
      });
      for (const c of own) {
        const v = live.get(c.id);
        if (v) Object.assign(c, { data: copy(v.data), schemaVersion: v.schemaVersion, syncedAt: c.updatedAt });
      }
      activations.push(activation);
      return Promise.resolve({ outcome: 'activated', activation: copy(activation) });
    },
    listSchemaHeads: () => {
      const heads = new Map<string, { activeRevision: number | null; latestRevision: number }>();
      for (const v of versions) {
        const head = heads.get(v.appId) ?? { activeRevision: null, latestRevision: 0 };
        if (apps.get(v.appId)?.activeSchemaId === v.id) head.activeRevision = v.revision;
        head.latestRevision = Math.max(head.latestRevision, v.revision);
        heads.set(v.appId, head);
      }
      return Promise.resolve(heads);
    },
    listActivations: (appId) =>
      Promise.resolve(
        activations
          .map((a, seq) => ({ a, seq }))
          .filter(({ a }) => a.appId === appId)
          .sort((x, y) => y.a.activatedAt.getTime() - x.a.activatedAt.getTime() || y.seq - x.seq)
          .map(({ a }) => copy(a)),
      ),

    listContents: (appId, langCode) =>
      Promise.resolve(
        contentsOf(appId)
          .filter((c) => langCode === undefined || c.langCode === langCode)
          .map((c) => copy(summaryOf(c)))
          .sort(byContentName),
      ),
    findContent: (id) => Promise.resolve(copy(contents.get(id))),
    insertContent: (row, first) =>
      lockLanguage(row.langCode, async () => {
        const hasLanguage = await languageExists(row.langCode);
        // Same order as Postgres: the app first, then the language.
        if (!apps.has(row.appId)) return 'no-app';
        if (!hasLanguage) return 'no-language';
        const gone = first && (await goneReferences(first.references));
        if (gone) return gone;
        if (contents.has(row.id) || contentKeyTaken(row)) return 'taken';
        const stored = { ...copy(row), syncedAt: row.updatedAt };
        contents.set(row.id, stored);
        if (first) storeVersion(stored, first.version, first.references);
        return copy(stored);
      }),
    updateContent: (id, patch) => {
      const current = contents.get(id);
      const write = async (): Promise<AppContentRecord | 'not-found' | 'no-language' | 'taken'> => {
        const row = contents.get(id);
        if (!row) return 'not-found';
        if (patch.langCode !== undefined && patch.langCode !== row.langCode && !(await languageExists(patch.langCode))) {
          return 'no-language';
        }
        const next = { ...row, ...patch };
        if (contentKeyTaken(next, id)) return 'taken';
        Object.assign(row, copy(patch));
        if (Object.keys(patch).length > 0 && patch.syncedAt === undefined) row.syncedAt = row.updatedAt;
        return copy(row);
      };
      const language = patch.langCode ?? current?.langCode;
      return language === undefined ? write() : lockLanguage(language, write);
    },
    deleteContent: (id) => {
      const row = contents.get(id);
      if (!row) return Promise.resolve('not-found');
      contents.delete(id);
      contentVersions = contentVersions.filter((v) => v.contentId !== id);
      references = references.filter((r) => r.contentId !== id);
      drafts = drafts.filter((d) => d.contentId !== id);
      return Promise.resolve(copy(row));
    },

    insertContentVersion: (contentId, version, refs, patch) => {
      const current = contents.get(contentId);
      const write = async (): Promise<AppContentRecord | 'not-found' | 'no-language' | 'taken' | ReferencesGone> => {
        const row = contents.get(contentId);
        if (!row) return 'not-found';
        if (patch.langCode !== undefined && patch.langCode !== row.langCode && !(await languageExists(patch.langCode))) {
          return 'no-language';
        }
        const gone = await goneReferences(refs);
        if (gone) return gone;
        if (contentKeyTaken({ ...row, ...patch }, contentId)) return 'taken';
        Object.assign(row, copy(patch), { syncedAt: patch.updatedAt });
        storeVersion(row, version, refs);
        return copy(row);
      };
      const language = patch.langCode ?? current?.langCode;
      return language === undefined ? write() : lockLanguage(language, write);
    },
    insertDraft: (draft) => {
      const { name, langCode } = draft;
      if (name === null || langCode === null) return Promise.resolve(contents.has(draft.contentId) ? storeDraft(draft) : 'not-found');
      // A proposed document: the same checks as a content's insert, and no other proposed document has its name.
      return lockLanguage(langCode, async () => {
        const hasLanguage = await languageExists(langCode);
        if (!apps.has(draft.appId)) return 'no-app';
        if (!hasLanguage) return 'no-language';
        const proposalTaken = drafts.some(
          (d) => isProposalPending(d) && d.appId === draft.appId && d.langCode === langCode && d.name === name && d.contentId !== draft.contentId,
        );
        if (contents.has(draft.contentId) || contentKeyTaken({ appId: draft.appId, langCode, name }) || proposalTaken) return 'taken';
        return storeDraft(draft);
      });
    },
    findDraft: (contentId, draftId) => Promise.resolve(copy(drafts.find((d) => d.contentId === contentId && d.id === draftId))),
    listDrafts: (contentIds) => {
      const out = new Map<string, Omit<AppContentDraftRecord, 'data'>[]>();
      for (const id of contentIds) {
        const own = drafts.filter((d) => d.contentId === id).reverse();
        if (own.length > 0) out.set(id, own.map(({ data: _data, ...summary }) => copy(summary)));
      }
      return Promise.resolve(out);
    },
    listProposals: (appId, langCode) =>
      Promise.resolve(
        drafts
          .filter((d) => isProposalPending(d) && d.appId === appId && (langCode === undefined || d.langCode === langCode))
          .reverse()
          .map(({ data: _data, ...summary }) => copy(summary)),
      ),
    deleteProposal: (contentId) => {
      if (contents.has(contentId) || !drafts.some((d) => d.contentId === contentId)) return Promise.resolve('not-found');
      drafts = drafts.filter((d) => d.contentId !== contentId);
      return Promise.resolve('deleted');
    },
    acceptDraft: (contentId, draftId, version, refs, patch, by, newContent) => {
      if (newContent) {
        // A proposed document: its draft must be pending, then the content's insert with the version as its first.
        return lockLanguage(newContent.langCode, async () => {
          const draft = pendingDraft(contentId, draftId);
          if (typeof draft === 'string') return draft;
          const hasLanguage = await languageExists(newContent.langCode);
          if (!apps.has(newContent.appId)) return 'no-app';
          if (!hasLanguage) return 'no-language';
          const gone = await goneReferences(refs);
          if (gone) return gone;
          if (contents.has(newContent.id) || contentKeyTaken(newContent)) return 'taken';
          if (draft.status !== 'pending') return 'not-pending';
          const stored = { ...copy(newContent), syncedAt: newContent.updatedAt };
          contents.set(stored.id, stored);
          storeVersion(stored, version, refs);
          review(draft, 'accepted', by);
          return copy(stored);
        });
      }
      const current = contents.get(contentId);
      const write = async (): Promise<AppContentRecord | 'not-found' | 'not-pending' | 'no-language' | 'taken' | ReferencesGone> => {
        const draft = pendingDraft(contentId, draftId);
        if (typeof draft === 'string') return draft;
        const row = contents.get(contentId);
        if (!row) return 'not-found';
        if (patch.langCode !== undefined && patch.langCode !== row.langCode && !(await languageExists(patch.langCode))) {
          return 'no-language';
        }
        const gone = await goneReferences(refs);
        if (gone) return gone;
        if (contentKeyTaken({ ...row, ...patch }, contentId)) return 'taken';
        // Checked again after the awaits: the draft may have been reviewed meanwhile.
        if (draft.status !== 'pending') return 'not-pending';
        Object.assign(row, copy(patch), { syncedAt: patch.updatedAt });
        storeVersion(row, version, refs);
        review(draft, 'accepted', by);
        return copy(row);
      };
      const language = patch.langCode ?? current?.langCode;
      return language === undefined ? write() : lockLanguage(language, write);
    },
    discardDraft: (contentId, draftId, by) => {
      const draft = pendingDraft(contentId, draftId);
      if (typeof draft === 'string') return Promise.resolve(draft);
      review(draft, 'discarded', by);
      return Promise.resolve(copy(draft));
    },
    listContentVersions: (contentId) => {
      const live = new Set(liveOf(contentId).map((v) => v.id));
      return Promise.resolve(
        contentVersions
          .filter((v) => v.contentId === contentId)
          .reverse()
          .map((v) => ({ ...copy(contentVersionSummaryOf(v)), live: live.has(v.id) })),
      );
    },
    findContentVersion: (contentId, versionId) => {
      const found = contentVersions.find((v) => v.contentId === contentId && v.id === versionId);
      return Promise.resolve(found ? { ...copy(found), live: isLive(found) } : undefined);
    },
    liveContentVersions: (contentIds) => {
      const out = new Map<string, ReturnType<typeof contentVersionSummaryOf>[]>();
      for (const id of contentIds) {
        const live = liveOf(id);
        if (live.length > 0) out.set(id, live.map((v) => copy(contentVersionSummaryOf(v))));
      }
      return Promise.resolve(out);
    },
    liveContentVersion: (contentId, schemaId) => Promise.resolve(copy(liveOf(contentId).find((v) => v.schemaId === schemaId))),
    listReferences: (ids) =>
      Promise.resolve(
        ids.flatMap((id) =>
          references
            .filter((r) => r.contentVersionId === id)
            .sort((a, b) => byCodeUnits(a.path, b.path))
            .map((r) => copy(r)),
        ),
      ),
    countReferences: (targets) =>
      Promise.resolve(new Set(references.filter(matches(targets)).filter((r) => contents.has(r.contentId)).map((r) => r.contentId)).size),
    targetApps: () => {
      const seen = new Map<string, TargetAppRecord>();
      for (const r of references) {
        const content = contents.get(r.contentId);
        const app = content ? apps.get(content.appId) : undefined;
        if (!content || !app) continue;
        seen.set(`${r.refType}\u0000${r.targetId}\u0000${app.id}`, { refType: r.refType, targetId: r.targetId, appId: app.id, appName: app.name });
      }
      return Promise.resolve([...seen.values()]);
    },
    appExists: (id) => Promise.resolve(apps.has(id)),
    findUsages: (targets) => {
      const byVersion = new Map<string, AppContentReferenceRecord[]>();
      for (const r of references.filter(matches(targets))) byVersion.set(r.contentVersionId, [...(byVersion.get(r.contentVersionId) ?? []), r]);
      const usages: UsageRecord[] = [];
      for (const [versionId, rows] of byVersion) {
        const first = rows[0];
        const content = first ? contents.get(first.contentId) : undefined;
        const app = content ? apps.get(content.appId) : undefined;
        const schema = first ? versions.find((v) => v.id === first.schemaId) : undefined;
        if (!first || !content || !app || !schema) continue;
        usages.push({
          appId: app.id,
          appName: app.name,
          contentId: content.id,
          contentName: content.name,
          langCode: content.langCode,
          contentVersionId: versionId,
          schemaId: schema.id,
          schemaRevision: schema.revision,
          schemaVersion: schema.schemaVersion,
          active: app.activeSchemaId === schema.id,
          references: [...rows].sort((a, b) => byCodeUnits(a.path, b.path)).map((r) => ({ path: r.path, type: r.refType, id: r.targetId })),
        });
      }
      return Promise.resolve(usages.sort(byUsage));
    },
    unsyncedContents: (appId) =>
      Promise.resolve(
        [...contents.values()]
          .filter((c) => (appId === undefined || c.appId === appId) && (c.syncedAt === null || c.syncedAt.getTime() !== c.updatedAt.getTime()))
          .sort((a, b) => byCodeUnits(a.id, b.id))
          .map((c) => copy(c)),
      ),
    sweepOrphans: () => {
      const before = { contentVersions: contentVersions.length, references: references.length, schemaVersions: versions.length, activations: activations.length };
      contentVersions = contentVersions.filter((v) => contents.has(v.contentId));
      references = references.filter((r) => contents.has(r.contentId));
      versions = versions.filter((v) => apps.has(v.appId));
      activations = activations.filter((a) => apps.has(a.appId));
      return Promise.resolve({
        contentVersions: before.contentVersions - contentVersions.length,
        references: before.references - references.length,
        schemaVersions: before.schemaVersions - versions.length,
        activations: before.activations - activations.length,
      });
    },

    countByLanguage: (langCode) =>
      Promise.resolve([...contents.values()].filter((c) => c.langCode === langCode).length),
  };
  previousReleases.set(repository, {
    deleteContentRow: (id) => {
      contents.delete(id);
      return Promise.resolve();
    },
    deleteAppRow: (id) => {
      apps.delete(id);
      return Promise.resolve();
    },
  });
  return repository;
}
