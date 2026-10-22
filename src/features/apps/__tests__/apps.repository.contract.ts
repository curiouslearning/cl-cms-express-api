import { randomUUID } from 'node:crypto';
import type { StepDefinitions } from 'jest-cucumber';
import { ftmDefinitionFixture, ftmEnglishStarterFixture } from '../apps.fixtures';
import type {
  AppContentRecord,
  AppContentSummaryRecord,
  AppRecord,
  AppsRepository,
  NewSchemaVersion,
  SchemaVersionWrite,
} from '../apps.repository';

export type AppsRepositoryFactory = () => Promise<AppsRepository>;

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
  (factory: AppsRepositoryFactory): StepDefinitions =>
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
