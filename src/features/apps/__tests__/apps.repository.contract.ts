import { randomUUID } from 'node:crypto';
import type { StepDefinitions } from 'jest-cucumber';
import { ftmDefinitionFixture, ftmEnglishStarterFixture } from '../apps.fixtures';
import type {
  ActivationWrite,
  AppContentRecord,
  BlockingContentRecord,
  AppContentSummaryRecord,
  AppContentDraftRecord,
  AppContentVersionRecord,
  AppPatch,
  NewContentDraft,
  AppRecord,
  AppsRepository,
  NewReference,
  NewSchemaVersion,
  SchemaVersionWrite,
  SweepCounts,
} from '../apps.repository';
import type { PreviousReleaseWrites } from '../apps.repository.mock';

export type AppsRepositoryFactory = () => Promise<AppsRepository>;
/** The previous release's writes on the same store (deleting rows alone, without this release's cascades). */
export type PreviousReleaseFactory = (repository: AppsRepository) => PreviousReleaseWrites;

const AT = new Date('2026-10-20T00:00:00.000Z');
const BY = 'editor@curiouslearning.org';

const app = (name: string): AppRecord => ({
  id: randomUUID(),
  name,
  url: 'https://games.example.org/',
  schema: { type: 'object', 'x-schema-version': '1.0.0' },
  schemaVersion: '1.0.0',
  schemaFetchedAt: null,
  activeSchemaId: null,
  engineSlug: null,
  createdAt: AT,
  updatedAt: AT,
  createdBy: BY,
});

const content = (appId: string, name: string, langCode: string): AppContentRecord => ({
  id: randomUUID(),
  appId,
  name,
  langCode,
  schemaVersion: '1.0.0',
  data: { title: name },
  createdAt: AT,
  updatedAt: AT,
  createdBy: BY,
  updatedBy: BY,
  syncedAt: null,
});

const list = (text: string): string[] => (text === '' ? [] : text.split(', '));

/** A schema version to save: a minimal definition and its stand-in compiled schemas, at `schemaVersion`. */
const schemaVersionRow = (appId: string, schemaVersion: string, by: string, at: Date): NewSchemaVersion => ({
  id: randomUUID(),
  appId,
  schemaVersion,
  definition: { format: 'cms-definition/1', schemaVersion, root: { type: 'object', fields: [] }, definitions: {} },
  compiled: { 'x-schema-version': schemaVersion, type: 'object', title: `compiled ${schemaVersion}` },
  publicSchema: { 'x-schema-version': schemaVersion, type: 'object' },
  warnings: [],
  versionSuggestion: { latest: null, bump: 'initial', suggested: '1.0.0', breakingChanges: [], additiveChanges: [] },
  source: 'builder',
  sourceUrl: null,
  createdAt: at,
  createdBy: by,
});
const labelOf = (c: AppContentSummaryRecord): string => `${c.name} (${c.langCode})`;

/** The contract every AppsRepository implementation must pass (apps.repository.feature). */
export const appsRepositoryContract =
  (factory: AppsRepositoryFactory, previousRelease: PreviousReleaseFactory): StepDefinitions =>
  ({ given, when, then }) => {
    let repo: AppsRepository;
    let result: unknown;
    let rounds: { deleted: unknown; inserted: unknown; appLeft: boolean; contentsLeft: number }[] = [];
    /** The id of the last deleted content, and the document last read. */
    let remembered = '';
    let document: Record<string, unknown> | undefined;

    const appNamed = async (name: string): Promise<AppRecord> => {
      const found = (await repo.listApps()).find((a) => a.name === name);
      if (!found) throw new Error(`No app "${name}"`);
      return found;
    };
    const contentNamed = async (name: string, langCode?: string): Promise<AppContentSummaryRecord> => {
      const apps = await repo.listApps();
      const all = (await Promise.all(apps.map((a) => repo.listContents(a.id)))).flat();
      const found = all.filter((c) => c.name === name && (langCode === undefined || c.langCode === langCode));
      if (found.length !== 1 || !found[0]) throw new Error(`Expected one content "${name}", found ${String(found.length)}`);
      return found[0];
    };
    const returned = (): AppRecord & AppContentRecord => {
      if (typeof result !== 'object' || result === null) throw new Error(`Expected a row, got ${String(result)}`);
      // Steps read only the fields of the kind of row they expect.
      return result as AppRecord & AppContentRecord;
    };

    given('an apps repository seeded with the seed', async () => {
      repo = await factory();
      result = undefined;
      rounds = [];
    });

    given(/^the app "([^"]*)"$/, async (name: string) => {
      expect(typeof (await repo.insertApp(app(name)))).toBe('object');
    });

    given(/^the content "([^"]*)" in "([^"]*)" for "([^"]*)"$/, async (name: string, lang: string, appName: string) => {
      expect(typeof (await repo.insertContent(content((await appNamed(appName)).id, name, lang)))).toBe('object');
    });

    // Apps --------------------------------------------------------------------------------------------------------

    when(/^I insert the app "([^"]*)"$/, async (name: string) => {
      result = await repo.insertApp(app(name));
    });

    when(/^I insert the app "([^"]*)" fetched at "([^"]*)"$/, async (name: string, at: string) => {
      result = await repo.insertApp({ ...app(name), schemaFetchedAt: new Date(at) });
    });

    when(/^I mark the schema of the app "([^"]*)" as fetched at "([^"]*)"$/, async (name: string, at: string) => {
      result = await repo.updateApp((await appNamed(name)).id, { schemaFetchedAt: new Date(at) });
    });

    when(/^I mark the schema of the app "([^"]*)" as uploaded$/, async (name: string) => {
      result = await repo.updateApp((await appNamed(name)).id, { schemaFetchedAt: null });
    });

    then(/^the app "([^"]*)" should have no schema fetch time$/, async (name: string) => {
      expect((await repo.findApp((await appNamed(name)).id))?.schemaFetchedAt).toBeNull();
    });

    then(/^the app "([^"]*)" should have the schema fetch time "([^"]*)"$/, async (name: string, at: string) => {
      expect((await repo.findApp((await appNamed(name)).id))?.schemaFetchedAt?.toISOString()).toBe(at);
    });

    then(/^the write should return the app "([^"]*)" with the schema fetch time "([^"]*)"$/, (name: string, at: string) => {
      const row = returned();
      expect([row.name, row.schemaFetchedAt?.toISOString()]).toEqual([name, at]);
    });

    // Engine links (spec 040) --------------------------------------------------------------------------------------

    when(/^I insert the app "([^"]*)" linked to the engine "([^"]*)"$/, async (name: string, engineSlug: string) => {
      result = await repo.insertApp({ ...app(name), engineSlug });
    });

    when(/^I link the app "([^"]*)" to the engine "([^"]*)"$/, async (name: string, engineSlug: string) => {
      result = await repo.updateApp((await appNamed(name)).id, { engineSlug });
    });

    when(/^I unlink the app "([^"]*)"$/, async (name: string) => {
      result = await repo.updateApp((await appNamed(name)).id, { engineSlug: null });
    });

    then(/^the app "([^"]*)" should be linked to the engine "([^"]*)"$/, async (name: string, engineSlug: string) => {
      expect((await repo.findApp((await appNamed(name)).id))?.engineSlug).toBe(engineSlug);
    });

    then(/^the app "([^"]*)" should be linked to no engine$/, async (name: string) => {
      expect((await repo.findApp((await appNamed(name)).id))?.engineSlug).toBeNull();
    });

    then(/^the app of the engine "([^"]*)" should be "([^"]*)"$/, async (engineSlug: string, name: string) => {
      expect((await repo.findAppByEngine(engineSlug))?.name).toBe(name);
    });

    then(/^the engine "([^"]*)" should have no app$/, async (engineSlug: string) => {
      expect(await repo.findAppByEngine(engineSlug)).toBeUndefined();
    });

    when(/^I rename the app "([^"]*)" to "([^"]*)"$/, async (from: string, to: string) => {
      result = await repo.updateApp((await appNamed(from)).id, { name: to });
    });

    when(/^I give the app "([^"]*)" a schema with the version "([^"]*)"$/, async (name: string, version: string) => {
      result = await repo.updateApp((await appNamed(name)).id, {
        schema: { type: 'object', 'x-schema-version': version },
        schemaVersion: version,
      });
    });

    when(/^I update the app "([^"]*)" with nothing$/, async (name: string) => {
      result = await repo.updateApp((await appNamed(name)).id, {});
    });

    when(/^I rename an unknown app to "([^"]*)"$/, async (name: string) => {
      result = await repo.updateApp(randomUUID(), { name });
    });

    when(/^I delete the app "([^"]*)"$/, async (name: string) => {
      result = await repo.deleteApp((await appNamed(name)).id);
    });

    when('I delete an unknown app', async () => {
      result = await repo.deleteApp(randomUUID());
    });

    then(/^the app names should be "(.*)"$/, async (names: string) => {
      expect((await repo.listApps()).map((a) => a.name)).toEqual(list(names));
    });

    then(
      /^the app "([^"]*)" should have the schema version "([^"]*)" and exactly the compiled schema of its version 1$/,
      async (name: string, version: string) => {
        const found = await repo.findApp((await appNamed(name)).id);
        const v1 = await repo.findSchemaVersion((await appNamed(name)).id, 1);
        expect(found?.schemaVersion).toBe(version);
        // Same keys, same order, same values: what was stored is what comes back.
        expect(JSON.stringify(found?.schema)).toBe(JSON.stringify(v1?.compiled));
      },
    );

    then(/^the content "([^"]*)" should be stamped "([^"]*)"$/, async (name: string, version: string) => {
      expect((await contentNamed(name)).schemaVersion).toBe(version);
    });

    then(/^"([^"]*)" should count (\d+) contents?$/, async (name: string, n: string) => {
      const counts = await repo.contentCounts();
      expect(counts.get((await appNamed(name)).id) ?? 0).toBe(Number(n));
    });

    then(/^the write should return the app "([^"]*)"$/, (name: string) => {
      expect(returned().name).toBe(name);
    });

    then(/^the write should return the app "([^"]*)" with the schema version "([^"]*)"$/, (name: string, version: string) => {
      const row = returned();
      expect([row.name, row.schemaVersion, row.schema['x-schema-version']]).toEqual([name, version, version]);
    });

    then(/^the write should report "(.*)"$/, (outcome: string) => {
      expect(result).toBe(outcome);
    });

    /** An app's change with a schema version, in one write (Git Issue #71): a builder save by BY at AT. */
    const changeWith = async (id: string, patch: AppPatch, version: string | undefined, base: string | undefined): Promise<void> => {
      result = await repo.updateAppWithVersion(
        id,
        patch,
        version === undefined
          ? undefined
          : { row: schemaVersionRow(id, version, BY, AT), baseRevision: base === undefined ? null : Number(base), options: { activationId: randomUUID() } },
      );
    };

    when(
      /^I rename the app "([^"]*)" to "([^"]*)" with (?:the version "([^"]*)" on (?:no base|base (\d+))|no version)$/,
      async (from: string, to: string, version: string | undefined, base: string | undefined) => {
        await changeWith((await appNamed(from)).id, { name: to }, version, base);
      },
    );

    when(
      /^I link the app "([^"]*)" to the engine "([^"]*)" with the version "([^"]*)" on (?:no base|base (\d+))$/,
      async (name: string, engineSlug: string, version: string, base: string | undefined) => {
        await changeWith((await appNamed(name)).id, { engineSlug }, version, base);
      },
    );

    when(/^I rename an unknown app to "([^"]*)" with the version "([^"]*)" on no base$/, async (name: string, version: string) => {
      await changeWith(randomUUID(), { name }, version, undefined);
    });

    // Contents ----------------------------------------------------------------------------------------------------

    when(/^I insert the content "([^"]*)" in "([^"]*)" for "([^"]*)"$/, async (name: string, lang: string, appName: string) => {
      result = await repo.insertContent(content((await appNamed(appName)).id, name, lang));
    });

    when(/^I insert the content "([^"]*)" in "([^"]*)" for an unknown app$/, async (name: string, lang: string) => {
      result = await repo.insertContent(content(randomUUID(), name, lang));
    });

    when(/^I rename the content "([^"]*)" to "([^"]*)"$/, async (from: string, to: string) => {
      result = await repo.updateContent((await contentNamed(from)).id, { name: to });
    });

    when(/^I move the content "([^"]*)" in "([^"]*)" to "([^"]*)"$/, async (name: string, from: string, to: string) => {
      result = await repo.updateContent((await contentNamed(name, from)).id, { langCode: to });
    });

    when(
      /^I replace the document of the content "([^"]*)" in "([^"]*)" stamped "([^"]*)"$/,
      async (name: string, lang: string, version: string) => {
        result = await repo.updateContent((await contentNamed(name, lang)).id, {
          data: { title: 'replaced', nested: { b: 1, a: [2, 1] } },
          schemaVersion: version,
          updatedAt: new Date('2026-10-21T00:00:00.000Z'),
          updatedBy: 'admin@curiouslearning.org',
        });
      },
    );

    when(/^I update the content "([^"]*)" in "([^"]*)" with nothing$/, async (name: string, lang: string) => {
      result = await repo.updateContent((await contentNamed(name, lang)).id, {});
    });

    when(/^I rename an unknown content to "([^"]*)"$/, async (name: string) => {
      result = await repo.updateContent(randomUUID(), { name });
    });

    when(/^I delete the content "([^"]*)"$/, async (name: string) => {
      const found = await contentNamed(name);
      result = await repo.deleteContent(found.id);
      remembered = found.id;
    });

    when(/^I delete the content "([^"]*)" again$/, async () => {
      result = await repo.deleteContent(remembered);
    });

    then(/^the contents of "([^"]*)" should be "(.*)"$/, async (appName: string, expected: string) => {
      expect((await repo.listContents((await appNamed(appName)).id)).map(labelOf)).toEqual(list(expected));
    });

    then(/^the contents of "([^"]*)" in "([^"]*)" should be "(.*)"$/, async (appName: string, lang: string, expected: string) => {
      expect((await repo.listContents((await appNamed(appName)).id, lang)).map(labelOf)).toEqual(list(expected));
    });

    then('no listed content should carry a document', async () => {
      for (const a of await repo.listApps()) {
        for (const c of await repo.listContents(a.id)) expect(Object.keys(c)).not.toContain('data');
      }
    });

    then(/^the content "([^"]*)" should hold exactly the English starter fixture$/, async (name: string) => {
      document = (await repo.findContent((await contentNamed(name)).id))?.data;
      expect(JSON.stringify(document)).toBe(JSON.stringify(ftmEnglishStarterFixture()));
    });

    then('that document should have 3 levels and the feedback audio 2 starting with a space', () => {
      const levels = document?.['Levels'];
      const audios = document?.['FeedbackAudios'];
      expect(Array.isArray(levels) ? levels.length : -1).toBe(3);
      expect(Array.isArray(audios) ? audios[1] : undefined).toMatch(/^ https:\/\//);
    });

    then(/^"([^"]*)" should count (\d+) app contents?$/, async (lang: string, n: string) => {
      expect(await repo.countByLanguage(lang)).toBe(Number(n));
    });

    then(/^the write should return the content "([^"]*)"$/, (name: string) => {
      expect(returned().name).toBe(name);
    });

    then(/^the write should return the content "([^"]*)" in "([^"]*)"$/, (name: string, lang: string) => {
      const row = returned();
      expect([row.name, row.langCode]).toEqual([name, lang]);
    });

    then(
      /^the write should return the content "([^"]*)" in "([^"]*)" stamped "([^"]*)"$/,
      async (name: string, lang: string, version: string) => {
        const row = returned();
        expect([row.name, row.langCode, row.schemaVersion]).toEqual([name, lang, version]);
        const stored = await repo.findContent(row.id);
        expect(JSON.stringify(stored?.data)).toBe(JSON.stringify({ title: 'replaced', nested: { b: 1, a: [2, 1] } }));
        expect(stored?.updatedBy).toBe('admin@curiouslearning.org');
      },
    );

    // Spec 017 -------------------------------------------------------------------------------------------------

    then(/^the app "([^"]*)" should have no active schema version$/, async (name: string) => {
      expect((await repo.findApp((await appNamed(name)).id))?.activeSchemaId).toBeNull();
    });

    then(/^the content "([^"]*)" should have no sync time$/, async (name: string) => {
      expect((await repo.findContent((await contentNamed(name)).id))?.syncedAt).toBeNull();
    });

    when(/^I mark the content "([^"]*)" as synced at "([^"]*)"$/, async (name: string, at: string) => {
      result = await repo.updateContent((await contentNamed(name)).id, { syncedAt: new Date(at) });
    });

    then(/^the content "([^"]*)" should have the sync time "([^"]*)"$/, async (name: string, at: string) => {
      expect((await repo.findContent((await contentNamed(name)).id))?.syncedAt?.toISOString()).toBe(at);
    });

    // Schema versions (spec 017) -----------------------------------------------------------------------------

    const saveVersion = async (name: string, version: string, base: number | null, by: string, at: string): Promise<SchemaVersionWrite> =>
      repo.insertSchemaVersion(schemaVersionRow((await appNamed(name)).id, version, by, new Date(at)), base, { activationId: randomUUID() });
    const written = (): SchemaVersionWrite => result as SchemaVersionWrite;

    given(
      /^I save the version "([^"]*)" of "([^"]*)" on (?:no base|base (\d+)), by "([^"]*)" at "([^"]*)"$/,
      async (version: string, name: string, base: string | undefined, by: string, at: string) => {
        result = await saveVersion(name, version, base === undefined ? null : Number(base), by, at);
      },
    );

    when(/^I save the version "([^"]*)" of an unknown app on no base$/, async (version: string) => {
      result = (await repo.insertSchemaVersion(schemaVersionRow(randomUUID(), version, BY, AT), null, { activationId: randomUUID() })).outcome;
    });

    then(/^the write should return revision (\d+), (activated|not activated)$/, (revision: string, activated: string) => {
      const write = written();
      if (write.outcome !== 'inserted') throw new Error(`Expected an insert, got ${JSON.stringify(write)}`);
      expect([write.version.revision, write.activated]).toEqual([Number(revision), activated === 'activated']);
    });

    then(/^the write should report a conflict with the latest revision (\d+)$/, (revision: string) => {
      expect(written()).toEqual({ outcome: 'conflict', latestRevision: Number(revision) });
    });

    then(/^the write should report the version taken by revision (\d+)$/, (revision: string) => {
      expect(written()).toEqual({ outcome: 'version-taken', revision: Number(revision) });
    });

    then(/^the write should report a version not greater than "([^"]*)"$/, (latest: string) => {
      expect(written()).toEqual({ outcome: 'version-not-greater', latestSchemaVersion: latest });
    });

    then(/^the app "([^"]*)" should have (\d+) schema versions?$/, async (name: string, n: string) => {
      expect(await repo.listSchemaVersions((await appNamed(name)).id)).toHaveLength(Number(n));
    });

    then(
      /^its version 1 should be "([^"]*)" from "([^"]*)" by "([^"]*)", holding the FTM definition fixture$/,
      async (version: string, source: string, by: string) => {
        const v1 = await repo.findSchemaVersion((await appNamed('Feed The Monster')).id, 1);
        expect([v1?.schemaVersion, v1?.source, v1?.createdBy]).toEqual([version, source, by]);
        expect(JSON.stringify(v1?.definition)).toBe(JSON.stringify(ftmDefinitionFixture()));
        expect(v1?.warnings.map((w) => w.code)).toContain('NESTED_OBJECT_LISTS');
      },
    );

    then(/^the app "([^"]*)" should be on version (\d+), holding its compiled schema$/, async (name: string, revision: string) => {
      const app = await repo.findApp((await appNamed(name)).id);
      const version = await repo.findSchemaVersion((await appNamed(name)).id, Number(revision));
      expect(app?.activeSchemaId).toBe(version?.id);
      expect(JSON.stringify(app?.schema)).toBe(JSON.stringify(version?.compiled));
      expect(app?.schemaVersion).toBe(version?.schemaVersion);
    });

    then(/^the app "([^"]*)" should have been updated at "([^"]*)"$/, async (name: string, at: string) => {
      expect((await repo.findApp((await appNamed(name)).id))?.updatedAt.toISOString()).toBe(at);
    });

    then(/^the activations of "([^"]*)" should be "(.*)"$/, async (name: string, expected: string) => {
      const app = await appNamed(name);
      const versions = await repo.listSchemaVersions(app.id);
      const revisionOf = (id: string | null): string => (id === null ? 'none' : String(versions.find((v) => v.id === id)?.revision));
      const activations = await repo.listActivations(app.id);
      expect(activations.map((a) => `${String(a.revision)} from ${revisionOf(a.previousSchemaId)} by ${a.activatedBy}`)).toEqual(list(expected));
    });

    then(/^the stored version (\d+) of "([^"]*)" should keep its version suggestion$/, async (revision: string, name: string) => {
      const version = await repo.findSchemaVersion((await appNamed(name)).id, Number(revision));
      expect(version?.versionSuggestion).toEqual({ latest: null, bump: 'initial', suggested: '1.0.0', breakingChanges: [], additiveChanges: [] });
    });

    when(
      /^two saves of "([^"]*)" on base (\d+) run at the same time, as "([^"]*)" and "([^"]*)"$/,
      async (name: string, base: string, a: string, b: string) => {
        result = await Promise.all([
          saveVersion(name, a, Number(base), BY, '2026-10-22T12:00:00.000Z'),
          saveVersion(name, b, Number(base), BY, '2026-10-22T12:00:00.000Z'),
        ]);
      },
    );

    then(/^one save should be revision (\d+) and the other a conflict with the latest revision (\d+)$/, (revision: string, latest: string) => {
      const writes = result as SchemaVersionWrite[];
      const inserted = writes.flatMap((w) => (w.outcome === 'inserted' ? [w.version.revision] : []));
      expect(inserted).toEqual([Number(revision)]);
      expect(writes.filter((w) => w.outcome === 'conflict')).toEqual([{ outcome: 'conflict', latestRevision: Number(latest) }]);
    });

    then(/^the versions of "([^"]*)" should be:$/, async (name: string, rows: Record<string, string>[]) => {
      const versions = await repo.listSchemaVersions((await appNamed(name)).id);
      expect(
        versions.map((v) => ({
          revision: String(v.revision),
          schemaVersion: v.schemaVersion,
          active: String(v.active),
          latest: String(v.latest),
          contentCount: String(v.contentCount),
          missingContentCount: String(v.missingContentCount),
        })),
      ).toEqual(rows);
    });

    then('no listed version should carry its documents', async () => {
      for (const a of await repo.listApps()) {
        for (const v of await repo.listSchemaVersions(a.id)) {
          expect(Object.keys(v)).not.toEqual(expect.arrayContaining(['definition']));
          expect(Object.keys(v).filter((k) => ['definition', 'compiled', 'publicSchema', 'warnings', 'versionSuggestion'].includes(k))).toEqual([]);
        }
      }
    });

    then(/^version (\d+) of "([^"]*)" should be found with the string "([^"]*)"$/, async (revision: string, name: string, version: string) => {
      const found = await repo.findSchemaVersion((await appNamed(name)).id, Number(revision));
      expect(found?.schemaVersion).toBe(version);
      expect((await repo.findSchemaVersionById(found?.id ?? ''))?.revision).toBe(Number(revision));
    });

    then(/^version (\d+) of "([^"]*)" should not be found$/, async (revision: string, name: string) => {
      expect(await repo.findSchemaVersion((await appNamed(name)).id, Number(revision))).toBeUndefined();
    });

    then('the versions of an unknown app should be empty', async () => {
      expect(await repo.listSchemaVersions(randomUUID())).toEqual([]);
    });

    then('no schema version or activation of the deleted app should remain', async () => {
      const deleted = returned();
      expect(await repo.listSchemaVersions(deleted.id)).toEqual([]);
      expect(await repo.listActivations(deleted.id)).toEqual([]);
    });

    // Content versions (spec 017) ----------------------------------------------------------------------------

    /** Named content versions ("v1") → their ids; named targets ("g1") → ids. */
    const versionIds = new Map<string, string>();
    const targetIds = new Map<string, string>();
    const idOf = (map: Map<string, string>, name: string): string => {
      const known = map.get(name);
      if (known) return known;
      const id = randomUUID();
      map.set(name, id);
      return id;
    };
    const nameOfVersion = (id: string): string => [...versionIds].find(([, v]) => v === id)?.[0] ?? id;
    const nameOfTarget = (id: string): string => [...targetIds].find(([, v]) => v === id)?.[0] ?? id;
    let clockMs = Date.parse('2026-10-22T00:00:00.000Z');
    const tick = (): Date => new Date((clockMs += 1000));

    /** "grapheme g1 at /a, sound s1 at /b" → reference rows. */
    const referencesOf = (text: string): NewReference[] =>
      list(text).map((item) => {
        const [refType = '', target = '', , path = ''] = item.split(' ');
        return { path, refType, targetId: idOf(targetIds, target), fingerprint: `fp-${target}` };
      });
    const targetsOf = (text: string) =>
      list(text).map((item) => {
        const [type = '', target = ''] = item.split(' ');
        return { type, id: idOf(targetIds, target) };
      });

    const versionRow = async (content: { id: string; appId: string }, name: string, revision: number, at: Date): Promise<AppContentVersionRecord> => {
      const schema = await repo.findSchemaVersion(content.appId, revision);
      if (!schema) throw new Error(`No revision ${String(revision)}`);
      return {
        id: idOf(versionIds, name),
        contentId: content.id,
        appId: content.appId,
        schemaId: schema.id,
        schemaVersion: schema.schemaVersion,
        data: { title: name },
        resolved: null,
        hasReferences: false,
        source: 'editor',
        basedOnVersionId: null,
        createdAt: at,
        createdBy: BY,
      };
    };

    given(/^the app "([^"]*)" with the versions "([^"]*)" and "([^"]*)"$/, async (name: string, first: string, second: string) => {
      expect(typeof (await repo.insertApp(app(name)))).toBe('object');
      expect((await saveVersion(name, first, null, BY, '2026-10-21T00:00:00.000Z')).outcome).toBe('inserted');
      expect((await saveVersion(name, second, 1, BY, '2026-10-21T00:01:00.000Z')).outcome).toBe('inserted');
    });

    const insertWithVersion = async (name: string, lang: string, appName: string, version: string, revision: number, refs: string) => {
      const row = content((await appNamed(appName)).id, name, lang);
      const first = await versionRow(row, version, revision, row.updatedAt);
      return repo.insertContent({ ...row, data: first.data, schemaVersion: first.schemaVersion }, { version: first, references: referencesOf(refs) });
    };

    given(
      /^the content "([^"]*)" in "([^"]*)" for "([^"]*)" with the version "([^"]*)" for revision (\d+) referencing "(.*)"$/,
      async (name: string, lang: string, appName: string, version: string, revision: string, refs: string) => {
        result = await insertWithVersion(name, lang, appName, version, Number(revision), refs);
        expect(typeof result).toBe('object');
      },
    );

    when(
      /^I insert the content "([^"]*)" in "([^"]*)" for "([^"]*)" with the version "([^"]*)" for revision (\d+) referencing "(.*)"$/,
      async (name: string, lang: string, appName: string, version: string, revision: string, refs: string) => {
        result = await insertWithVersion(name, lang, appName, version, Number(revision), refs);
      },
    );

    const saveContentVersion = async (name: string, version: string, revision: number, refs: string, patch: Partial<AppContentRecord> = {}, at = tick()) => {
      const target = await contentNamed(name);
      const row = await versionRow(target, version, revision, at);
      return repo.insertContentVersion(target.id, row, referencesOf(refs), { updatedAt: at, updatedBy: BY, ...patch });
    };

    when(/^I save the version "([^"]*)" of "([^"]*)" for revision (\d+) referencing "(.*)"$/, async (version: string, name: string, revision: string, refs: string) => {
      result = await saveContentVersion(name, version, Number(revision), refs);
    });

    when(/^I save a content version of "([^"]*)" for revision (\d+) of "([^"]*)"$/, async (name: string, revision: string) => {
      result = await saveContentVersion(name, `cv-${name}`, Number(revision), '');
    });

    when(/^I save the version "([^"]*)" of "([^"]*)" for revision (\d+) moving it to "([^"]*)"$/, async (version: string, name: string, revision: string, lang: string) => {
      result = await saveContentVersion(name, version, Number(revision), '', { langCode: lang });
    });

    when(/^I save the version "([^"]*)" of "([^"]*)" for revision (\d+) renaming it "([^"]*)"$/, async (version: string, name: string, revision: string, to: string) => {
      result = await saveContentVersion(name, version, Number(revision), '', { name: to });
    });

    when(/^I save the version "([^"]*)" of an unknown content for revision (\d+)$/, async (version: string, revision: string) => {
      const zebra = await appNamed('Zebra');
      const row = await versionRow({ id: randomUUID(), appId: zebra.id }, version, Number(revision), AT);
      result = await repo.insertContentVersion(row.contentId, row, [], { updatedAt: AT, updatedBy: BY });
    });

    when(/^I save the versions "([^"]*)" and "([^"]*)" of "([^"]*)" for revision (\d+) at the same instant$/, async (a: string, b: string, name: string, revision: string) => {
      const at = tick();
      await saveContentVersion(name, a, Number(revision), '', {}, at);
      await saveContentVersion(name, b, Number(revision), '', {}, at);
    });

    then(/^the content "([^"]*)" should have (\d+) content versions?, for revision (\d+), live, without references$/, async (name: string, n: string, revision: string) => {
      const target = await contentNamed(name);
      const versions = await repo.listContentVersions(target.id);
      const schema = await repo.findSchemaVersion(target.appId, Number(revision));
      expect(versions.map((v) => [v.schemaId, v.live, v.hasReferences])).toEqual(Array.from({ length: Number(n) }, () => [schema?.id, true, false]));
    });

    then(/^the content "([^"]*)" should be synced$/, async (name: string) => {
      const found = await repo.findContent((await contentNamed(name)).id);
      expect(found?.syncedAt?.toISOString()).toBe(found?.updatedAt.toISOString());
    });

    then(/^the content "([^"]*)" should mirror "([^"]*)" stamped "([^"]*)"$/, async (name: string, version: string, stamp: string) => {
      const found = await repo.findContent((await contentNamed(name)).id);
      expect([found?.data, found?.schemaVersion]).toEqual([{ title: version }, stamp]);
    });

    const liveLabels = async (name: string): Promise<string[]> => {
      const target = await contentNamed(name);
      const versions = await repo.listSchemaVersions(target.appId);
      const live = (await repo.liveContentVersions([target.id])).get(target.id) ?? [];
      return live.map((v) => `${nameOfVersion(v.id)} for ${String(versions.find((s) => s.id === v.schemaId)?.revision)}`);
    };

    then(/^the live versions of "([^"]*)" should be "(.*)"$/, async (name: string, expected: string) => {
      expect(await liveLabels(name)).toEqual(list(expected));
    });

    then(/^the versions of "([^"]*)" should be "(.*)"$/, async (name: string, expected: string) => {
      const versions = await repo.listContentVersions((await contentNamed(name)).id);
      expect(versions.map((v) => `${nameOfVersion(v.id)} ${v.live ? 'live' : 'superseded'}`)).toEqual(list(expected));
    });

    then(/^the references of the live versions of "([^"]*)" should be "(.*)"$/, async (name: string, expected: string) => {
      const target = await contentNamed(name);
      const live = (await repo.liveContentVersions([target.id])).get(target.id) ?? [];
      const rows = await repo.listReferences(live.map((v) => v.id));
      expect(rows.map((r) => `${nameOfVersion(r.contentVersionId)} ${r.path} ${r.refType} ${nameOfTarget(r.targetId)}`)).toEqual(list(expected));
      for (const r of rows) expect([r.contentId, r.fingerprint]).toEqual([target.id, `fp-${nameOfTarget(r.targetId)}`]);
    });

    then(/^no content version "([^"]*)" should exist$/, async (version: string) => {
      const id = versionIds.get(version) ?? '';
      for (const a of await repo.listApps()) {
        for (const c of await repo.listContents(a.id)) expect(await repo.findContentVersion(c.id, id)).toBeUndefined();
      }
      expect(await repo.listReferences([id])).toEqual([]);
    });

    then(/^the version "([^"]*)" of "([^"]*)" should be found, (live|superseded), with its document$/, async (version: string, name: string, state: string) => {
      const found = await repo.findContentVersion((await contentNamed(name)).id, idOf(versionIds, version));
      expect([found?.data, found?.live]).toEqual([{ title: version }, state === 'live']);
    });

    then(/^the version "([^"]*)" of "([^"]*)" should not be found$/, async (version: string, name: string) => {
      expect(await repo.findContentVersion((await contentNamed(name)).id, idOf(versionIds, version))).toBeUndefined();
    });

    then(/^the live version of "([^"]*)" for revision (\d+) should be (?:"([^"]*)"|none)$/, async (name: string, revision: string, version: string | undefined) => {
      const target = await contentNamed(name);
      const schema = await repo.findSchemaVersion(target.appId, Number(revision));
      const live = await repo.liveContentVersion(target.id, schema?.id ?? '');
      expect(live === undefined ? undefined : nameOfVersion(live.id)).toBe(version);
      if (live) expect(live.data).toEqual({ title: version });
    });

    // Drafts (Git Issue #120) ---------------------------------------------------------------------------------

    const REVIEW = { by: 'reviewer@curiouslearning.org', at: new Date('2026-12-21T10:00:00.000Z') };

    /** A draft (Git Issue #120) with the document `{ title: <name> }`, for a revision of the content's app. */
    const draftRow = async (content: { id: string; appId: string }, name: string, revision: number, at: Date): Promise<NewContentDraft> => {
      const { resolved: _resolved, ...version } = await versionRow(content, name, revision, at);
      return { ...version, name: null, langCode: null };
    };

    when(/^I draft the version "([^"]*)" of "([^"]*)" for revision (\d+)$/, async (version: string, name: string, revision: string) => {
      result = await repo.insertDraft(await draftRow(await contentNamed(name), version, Number(revision), tick()));
    });

    when(/^I draft the version "([^"]*)" of an unknown content for revision (\d+)$/, async (version: string, revision: string) => {
      result = await repo.insertDraft(await draftRow({ id: randomUUID(), appId: (await appNamed('Zebra')).id }, version, Number(revision), AT));
    });

    /** Proposed documents (a token's create, no content row): their content id and language, by name. */
    const proposalsMap = new Map<string, { id: string; langCode: string }>();
    let proposalsOf: AppsRepository | undefined;
    /** The map of this scenario's repository (each scenario has a new one). */
    const proposalsNow = (): Map<string, { id: string; langCode: string }> => {
      if (proposalsOf !== repo) {
        proposalsMap.clear();
        proposalsOf = repo;
      }
      return proposalsMap;
    };
    const proposalNamed = (name: string): { id: string; langCode: string } => {
      const found = proposalsNow().get(name);
      if (!found) throw new Error(`No proposed document "${name}"`);
      return found;
    };

    const propose = async (name: string, lang: string, appName: string, draft: string, revision: string): Promise<void> => {
      // Always a new document; the first one of a name is the one the other steps mean.
      const id = randomUUID();
      if (!proposalsNow().has(name)) proposalsNow().set(name, { id, langCode: lang });
      const row = await draftRow({ id, appId: (await appNamed(appName)).id }, draft, Number(revision), tick());
      result = await repo.insertDraft({ ...row, name, langCode: lang });
    };
    when(/^I propose the document "([^"]*)" in "([^"]*)" for "([^"]*)" with the draft "([^"]*)" for revision (\d+)$/, propose);

    when(/^I propose the draft "([^"]*)" of the proposed document "([^"]*)" for revision (\d+)$/, async (draft: string, name: string, revision: string) => {
      const { id, langCode } = proposalNamed(name);
      const row = await draftRow({ id, appId: (await appNamed('Zebra')).id }, draft, Number(revision), tick());
      result = await repo.insertDraft({ ...row, name, langCode });
    });

    when('I propose a document for an unknown app', async () => {
      const row = await draftRow({ id: randomUUID(), appId: (await appNamed('Zebra')).id }, 'px', 1, AT);
      result = await repo.insertDraft({ ...row, appId: randomUUID(), name: 'Lost', langCode: 'fr' });
    });

    then(/^the content count of "([^"]*)" should be (\d+)$/, async (name: string, n: string) => {
      expect((await repo.contentCounts()).get((await appNamed(name)).id) ?? 0).toBe(Number(n));
    });

    then(/^the proposals of "([^"]*)" should be "(.*)"$/, async (name: string, expected: string) => {
      const listed = await repo.listProposals((await appNamed(name)).id);
      expect(listed.map((d) => `${String(d.name)} (${String(d.langCode)}) ${nameOfVersion(d.id)}`)).toEqual(list(expected));
    });

    then(/^the drafts of the proposed document "([^"]*)" should be "(.*)"$/, async (name: string, expected: string) => {
      const { id } = proposalNamed(name);
      const drafts = (await repo.listDrafts([id])).get(id) ?? [];
      expect(drafts.map((d) => `${nameOfVersion(d.id)} ${reviewOf(d)}`)).toEqual(list(expected));
    });

    when(
      /^I accept the draft "([^"]*)" of the proposed document "([^"]*)" as the version "([^"]*)" for revision (\d+) referencing "(.*)"$/,
      async (draft: string, name: string, version: string, revision: string, refs: string) => {
        const { id, langCode } = proposalNamed(name);
        const appId = (await appNamed('Zebra')).id;
        const at = tick();
        const row = { ...(await versionRow({ id, appId }, version, Number(revision), at)), source: 'accepted', basedOnVersionId: idOf(versionIds, draft) };
        const newContent: AppContentRecord = { ...content(appId, name, langCode), id, data: row.data, schemaVersion: row.schemaVersion, createdAt: at, updatedAt: at };
        result = await repo.acceptDraft(id, idOf(versionIds, draft), row, referencesOf(refs), { updatedAt: at, updatedBy: REVIEW.by }, REVIEW, newContent);
      },
    );

    when(/^I discard the draft "([^"]*)" of the proposed document "([^"]*)"$/, async (draft: string, name: string) => {
      result = await repo.discardDraft(proposalNamed(name).id, idOf(versionIds, draft), REVIEW);
    });

    when(/^I delete the proposed document "([^"]*)"$/, async (name: string) => {
      const id = proposalsNow().get(name)?.id ?? (await contentNamed(name)).id;
      result = await repo.deleteProposal(id);
    });

    when(
      /^I accept the draft "([^"]*)" of "([^"]*)" as the version "([^"]*)" for revision (\d+) referencing "(.*)"$/,
      async (draft: string, name: string, version: string, revision: string, refs: string) => {
        const target = await contentNamed(name);
        const at = tick();
        const row = { ...(await versionRow(target, version, Number(revision), at)), source: 'accepted', basedOnVersionId: idOf(versionIds, draft) };
        result = await repo.acceptDraft(target.id, idOf(versionIds, draft), row, referencesOf(refs), { updatedAt: at, updatedBy: REVIEW.by }, REVIEW);
      },
    );

    when(/^I discard the draft "([^"]*)" of "([^"]*)"$/, async (draft: string, name: string) => {
      result = await repo.discardDraft((await contentNamed(name)).id, idOf(versionIds, draft), REVIEW);
    });

    when(/^I delete the content "([^"]*)", keeping live ones$/, async (name: string) => {
      result = await repo.deleteContent((await contentNamed(name)).id, { keepLive: true });
    });

    const reviewOf = (d: { status: string; reviewedBy: string | null; reviewedAt: Date | null }): string =>
      d.reviewedBy === null ? d.status : `${d.status} by ${d.reviewedBy === REVIEW.by && d.reviewedAt?.getTime() === REVIEW.at.getTime() ? 'the reviewer' : d.reviewedBy}`;

    then(/^the write should return the draft "([^"]*)", (.+)$/, (version: string, status: string) => {
      const draft = result as AppContentDraftRecord;
      expect([nameOfVersion(draft.id), reviewOf(draft)]).toEqual([version, status]);
    });

    then(/^the drafts of "([^"]*)" should be "(.*)"$/, async (name: string, expected: string) => {
      const target = await contentNamed(name);
      const drafts = (await repo.listDrafts([target.id])).get(target.id) ?? [];
      expect(drafts.map((d) => `${nameOfVersion(d.id)} ${reviewOf(d)}`)).toEqual(list(expected));
    });

    then(/^the draft "([^"]*)" of "([^"]*)" should be found, "([^"]*)", with its document$/, async (version: string, name: string, status: string) => {
      const found = await repo.findDraft((await contentNamed(name)).id, idOf(versionIds, version));
      expect([found?.data, found?.status]).toEqual([{ title: version }, status]);
    });

    then(/^(\d+) contents? should reference "(.*)"$/, async (n: string, targets: string) => {
      expect(await repo.countReferences(targetsOf(targets))).toBe(Number(n));
    });

    then(/^the usages of "(.*)" should be:$/, async (targets: string, rows: Record<string, string>[]) => {
      const usages = await repo.findUsages(targetsOf(targets));
      expect(
        usages.map((u) => ({
          content: u.contentName,
          language: u.langCode,
          version: nameOfVersion(u.contentVersionId),
          revision: String(u.schemaRevision),
          schemaVersion: u.schemaVersion,
          active: String(u.active),
          references: u.references.map((r) => `${r.path} ${r.type} ${nameOfTarget(r.id)}`).join(', '),
        })),
      ).toEqual(rows);
    });

    given(/^the previous release created the content "([^"]*)" in "([^"]*)" for "([^"]*)"$/, async (name: string, lang: string, appName: string) => {
      const row = content((await appNamed(appName)).id, name, lang);
      expect(typeof (await repo.insertContent(row))).toBe('object');
      // The previous release does not know the sync time.
      expect(typeof (await repo.updateContent(row.id, { syncedAt: null }))).toBe('object');
    });

    given(/^the previous release edited the content "([^"]*)" at "([^"]*)"$/, async (name: string, at: string) => {
      const target = await repo.findContent((await contentNamed(name)).id);
      expect(typeof (await repo.updateContent(target?.id ?? '', { data: { title: 'edited' }, updatedAt: new Date(at), syncedAt: target?.syncedAt ?? null }))).toBe('object');
    });

    then(/^the unsynced contents of "([^"]*)" should be "(.*)"$/, async (appName: string, expected: string) => {
      const rows = await repo.unsyncedContents((await appNamed(appName)).id);
      expect(rows.map((c) => c.name).sort()).toEqual(list(expected));
    });

    then(/^the unsynced contents should include "(.*)" and not "(.*)"$/, async (included: string, excluded: string) => {
      const names = (await repo.unsyncedContents()).map((c) => c.name);
      expect(names).toEqual(expect.arrayContaining(list(included)));
      for (const name of list(excluded)) expect(names).not.toContain(name);
    });

    when(/^the previous release deletes the content "([^"]*)" and the app "([^"]*)"$/, async (name: string, appName: string) => {
      const writes = previousRelease(repo);
      const target = await contentNamed(name);
      await writes.deleteContentRow(target.id);
      await writes.deleteAppRow((await appNamed(appName)).id);
    });

    when('I sweep the orphans', async () => {
      result = await repo.sweepOrphans();
    });

    then(
      /^the sweep should have removed (\d+) content versions?, (\d+) references?, (\d+) schema versions? and (\d+) activations?$/,
      (versions: string, refs: string, schemas: string, activations: string) => {
        expect(result as SweepCounts).toEqual({
          contentVersions: Number(versions),
          references: Number(refs),
          schemaVersions: Number(schemas),
          activations: Number(activations),
        });
      },
    );

    // An app with its first version (T024) ---------------------------------------------------------------------

    let firstVersionOf = new Map<string, NewSchemaVersion>();

    when(/^I insert the app "([^"]*)" with its first version "([^"]*)"$/, async (name: string, version: string) => {
      const row = app(name);
      const first = schemaVersionRow(row.id, version, BY, AT);
      result = await repo.insertApp(row, { version: first, activationId: randomUUID() });
      if (typeof result === 'object') firstVersionOf = new Map([...firstVersionOf, [name, first]]);
    });

    when(/^I insert the app "([^"]*)" with the first version of "([^"]*)" again$/, async (name: string, other: string) => {
      const first = firstVersionOf.get(other);
      if (!first) throw new Error(`No first version of ${other}`);
      result = await repo.insertApp(app(name), { version: { ...first, schemaVersion: '9.0.0' }, activationId: randomUUID() });
    });

    // The mirror (T022) -------------------------------------------------------------------------------------------

    when(/^I save the version "([^"]*)" of "([^"]*)" with a reference field on (?:no base|base (\d+))$/, async (version: string, name: string, base: string | undefined) => {
      const row = schemaVersionRow((await appNamed(name)).id, version, BY, AT);
      // A compiled authoring schema with a reference field, and a property that happens to be named x-cms-ref.
      row.compiled = {
        'x-schema-version': version,
        type: 'object',
        additionalProperties: false,
        properties: {
          letter: { type: 'object', 'x-cms-ref': ['grapheme'], required: ['type', 'id'], additionalProperties: false, properties: { type: { enum: ['grapheme'] }, id: { type: 'string' } } },
          'x-cms-ref': { type: 'string', default: 'kept' },
        },
      };
      result = await repo.insertSchemaVersion(row, base === undefined ? null : Number(base), { activationId: randomUUID() });
      expect((result as SchemaVersionWrite).outcome).toBe('inserted');
    });

    then(/^the app "([^"]*)" should hold the mirror of version (\d+): no x-cms-ref, everything else equal$/, async (name: string, revision: string) => {
      const target = await appNamed(name);
      const version = await repo.findSchemaVersion(target.id, Number(revision));
      const stored = (await repo.findApp(target.id))?.schema;
      const letter = { type: 'object', required: ['type', 'id'], additionalProperties: false, properties: { type: { enum: ['grapheme'] }, id: { type: 'string' } } };
      expect(JSON.stringify(stored)).toBe(
        JSON.stringify({ 'x-schema-version': version?.schemaVersion, type: 'object', additionalProperties: false, properties: { letter, 'x-cms-ref': { type: 'string', default: 'kept' } } }),
      );
      expect(JSON.stringify(version?.compiled)).toContain('"x-cms-ref":["grapheme"]');
    });

    // Activation (spec 017) -------------------------------------------------------------------------------------

    const blockersOf = (rows: BlockingContentRecord[]): string[] => rows.map((b) => `${b.name} ${b.langCode} ${b.reason}`);
    const activationOf = (): ActivationWrite => result as ActivationWrite;
    let noted: { versions: unknown; contents: Map<string, { data: unknown; schemaVersion: string; updatedAt: string }> } | undefined;

    const snapshotOf = async (appName: string) => {
      const target = await appNamed(appName);
      const rows = await repo.listContents(target.id);
      const versions = await Promise.all(rows.map(async (c) => Promise.all((await repo.listContentVersions(c.id)).map((v) => repo.findContentVersion(c.id, v.id)))));
      const contents = new Map<string, { data: unknown; schemaVersion: string; updatedAt: string }>();
      for (const c of rows) {
        const found = await repo.findContent(c.id);
        if (found) contents.set(c.id, { data: JSON.stringify(found.data), schemaVersion: found.schemaVersion, updatedAt: found.updatedAt.toISOString() });
      }
      return { versions: JSON.stringify(versions), contents };
    };

    then(/^the readiness of revision (\d+) of "([^"]*)" should be "(.*)"$/, async (revision: string, name: string, expected: string) => {
      const target = await appNamed(name);
      const schema = await repo.findSchemaVersion(target.id, Number(revision));
      expect(blockersOf(await repo.readiness(target.id, schema?.id ?? ''))).toEqual(list(expected));
    });

    when(
      /^I activate revision (\d+) of "([^"]*)" by "([^"]*)" at "([^"]*)"(?: with the fetch time "([^"]*)")?$/,
      async (revision: string, name: string, by: string, at: string, fetchedAt?: string) => {
        const target = await appNamed(name);
        const schema = await repo.findSchemaVersion(target.id, Number(revision));
        const schemaFetchedAt = fetchedAt === undefined ? null : new Date(fetchedAt);
        result = await repo.activateSchemaVersion(target.id, schema?.id ?? '', { activationId: randomUUID(), by, at: new Date(at), schemaFetchedAt });
      },
    );

    when(/^I activate revision (\d+) of "([^"]*)" as a version of "([^"]*)"$/, async (revision: string, owner: string, name: string) => {
      const schema = await repo.findSchemaVersion((await appNamed(owner)).id, Number(revision));
      result = await repo.activateSchemaVersion((await appNamed(name)).id, schema?.id ?? '', { activationId: randomUUID(), by: BY, at: AT, schemaFetchedAt: null });
    });

    when('I activate a version of an unknown app', async () => {
      const schema = await repo.findSchemaVersion((await appNamed('Zebra')).id, 1);
      result = await repo.activateSchemaVersion(randomUUID(), schema?.id ?? '', { activationId: randomUUID(), by: BY, at: AT, schemaFetchedAt: null });
    });

    then(/^the activation should report "([^"]*)"$/, (outcome: string) => {
      expect(activationOf()).toEqual({ outcome });
    });

    then(/^the activation should be blocked by "(.*)"$/, (expected: string) => {
      const write = activationOf();
      if (write.outcome !== 'blocked') throw new Error(`Expected blocked, got ${JSON.stringify(write)}`);
      expect(blockersOf(write.blocking)).toEqual(list(expected));
    });

    then(
      /^the activation should be revision (\d+) from revision (\d+) by "([^"]*)" at "([^"]*)"$/,
      async (revision: string, previous: string, by: string, at: string) => {
        const write = activationOf();
        if (write.outcome !== 'activated') throw new Error(`Expected an activation, got ${JSON.stringify(write)}`);
        const prev = await repo.findSchemaVersionById(write.activation.previousSchemaId ?? '');
        expect([write.activation.revision, prev?.revision, write.activation.activatedBy, write.activation.activatedAt.toISOString()]).toEqual([
          Number(revision),
          Number(previous),
          by,
          at,
        ]);
      },
    );

    when(/^I note every content version and content of "([^"]*)"$/, async (name: string) => {
      noted = await snapshotOf(name);
    });

    then(/^every content version of "([^"]*)" should be as noted, and every content's update time too$/, async (name: string) => {
      const now = await snapshotOf(name);
      expect(now.versions).toBe(noted?.versions);
      expect([...now.contents].map(([id, c]) => [id, c.updatedAt])).toEqual([...(noted?.contents ?? [])].map(([id, c]) => [id, c.updatedAt]));
    });

    then(/^every mirror of "([^"]*)" should be as noted$/, async (name: string) => {
      const now = await snapshotOf(name);
      expect([...now.contents].map(([id, c]) => [id, c.data, c.schemaVersion])).toEqual([...(noted?.contents ?? [])].map(([id, c]) => [id, c.data, c.schemaVersion]));
    });

    // Races -------------------------------------------------------------------------------------------------------

    when(/^an app is deleted while a content is inserted for it, (\d+) times$/, async (times: string) => {
      for (let i = 0; i < Number(times); i += 1) {
        const target = app(`Racer ${String(i)}`);
        expect(typeof (await repo.insertApp(target))).toBe('object');
        const [deleted, inserted] = await Promise.all([
          repo.deleteApp(target.id),
          repo.insertContent(content(target.id, 'Racing content', 'en')),
        ]);
        rounds.push({
          deleted,
          inserted,
          appLeft: (await repo.findApp(target.id)) !== undefined,
          contentsLeft: (await repo.listContents(target.id)).length,
        });
      }
    });

    then('no round should have both deleted the app and kept the content', () => {
      expect(rounds.length).toBeGreaterThan(0);
      for (const round of rounds) {
        const kept = typeof round.inserted === 'object';
        const deleted = typeof round.deleted === 'object';
        // Exactly one wins: the delete (the insert reports no-app) or the insert (the delete reports in-use).
        expect(deleted && kept).toBe(false);
        expect(round.appLeft || round.contentsLeft === 0).toBe(true);
        if (deleted) expect(round.inserted).toBe('no-app');
        else expect(round.deleted).toBe('in-use');
      }
    });
  };
