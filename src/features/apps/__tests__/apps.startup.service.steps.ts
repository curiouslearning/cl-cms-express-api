import { randomUUID } from 'node:crypto';
import { DrizzleQueryError } from 'drizzle-orm';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { DatabaseError } from 'pg';
import { featurePath } from '@test/support/test-app';
import { FTM_ENGLISH_STARTER_ID } from '../apps.fixtures';
import type { AppsRepository } from '../apps.repository';
import { importJsonSchema } from '../apps.import';
import { createMockAppsRepository, mockPreviousRelease } from '../apps.repository.mock';
import { createSchemaVersionsService } from '../apps.schema-versions.service';
import { startUpSync, type StartUpSyncReport } from '../apps.startup';

const CLOSED = { 'x-schema-version': '1.0.0', type: 'object', additionalProperties: false, properties: {} };
const ADMIN = 'admin@curiouslearning.org';

const steps: StepDefinitions = ({ given, when, then }) => {
  let repository: AppsRepository;
  let report: StartUpSyncReport;
  let warnings: { msg: string; fields: Record<string, unknown> | undefined }[];
  const ids = new Map<string, string>();

  const legacyApp = async (name: string, schemaFetchedAt: Date | null = null): Promise<void> => {
    const id = randomUUID();
    const at = new Date('2026-10-20T00:00:00.000Z');
    await repository.insertApp({ id, name, url: 'https://games.example.org/', schema: CLOSED, schemaVersion: '1.0.0', schemaFetchedAt, activeSchemaId: null, engineSlug: null, createdAt: at, updatedAt: at, createdBy: ADMIN });
    ids.set(name, id);
  };

  given('the seeded apps repository', () => {
    repository = createMockAppsRepository();
    warnings = [];
  });

  // Versions saved and activated as an admin would, after the sync (Git Issue #73).
  const versions = () =>
    createSchemaVersionsService({ repository, fetchSchema: () => Promise.reject(new Error('no fetch in this test')) });
  const appNamed = async (name: string) => {
    const app = await repository.findApp(ids.get(name) ?? '');
    if (!app) throw new Error(`No app "${name}"`);
    return app;
  };

  given(/^the seeded apps repository with a legacy app "(.*)" fetched at "(.*)"$/, async (name: string, at: string) => {
    repository = createMockAppsRepository();
    warnings = [];
    await legacyApp(name, new Date(at));
  });

  given(/^the app "(.*)" has a second version, fetched from its URL and activated$/, async (name: string) => {
    const imported = importJsonSchema({ ...CLOSED, 'x-schema-version': '1.1.0', properties: { title: { type: 'string' } } });
    if (!imported.ok) throw new Error(imported.reason);
    const service = versions();
    const provenance = { source: 'import-app-url' as const, sourceUrl: 'https://games.example.org/content-schema.json' };
    await service.saveDefinition(await appNamed(name), imported.definition, 1, provenance, ADMIN);
    await service.activate(ids.get(name) ?? '', 2, ADMIN);
    // The fetched version in force has a fetch time, so the next step's null comes from activating revision 1.
    expect((await appNamed(name)).schemaFetchedAt).not.toBeNull();
  });

  when(/^revision (\d+) of the app "(.*)" is activated again$/, async (revision: string, name: string) => {
    await versions().activate(ids.get(name) ?? '', Number(revision), ADMIN);
  });

  then(/^the app "(.*)" should have the fetch time "(.*)"$/, async (name: string, at: string) => {
    expect((await appNamed(name)).schemaFetchedAt?.toISOString()).toBe(at);
  });

  then(/^the app "(.*)" should have no fetch time$/, async (name: string) => {
    expect((await appNamed(name)).schemaFetchedAt).toBeNull();
  });

  given('the previous release deleted the English starter row', async () => {
    await mockPreviousRelease(repository).deleteContentRow(FTM_ENGLISH_STARTER_ID);
  });

  const withBrokenApp = async (a: string, b: string, broken: string, failure: Error): Promise<void> => {
    const base = createMockAppsRepository();
    repository = base;
    warnings = [];
    await legacyApp(a);
    await legacyApp(b);
    repository = {
      ...base,
      unsyncedContents: (appId) => (appId === ids.get(broken) ? Promise.reject(failure) : base.unsyncedContents(appId)),
    };
  };

  given(/^the seeded apps repository with two legacy apps "(.*)" and "(.*)", where reading "(.*)"'s contents fails$/, (a: string, b: string, broken: string) =>
    withBrokenApp(a, b, broken, new Error('disk on fire')),
  );

  // Git Issue #149: the query builder's error around the pg driver's, its parameters in its message.
  given(
    /^the seeded apps repository with two legacy apps "(.*)" and "(.*)", where reading "(.*)"'s contents fails with the query builder's error for "(.*)"$/,
    (a: string, b: string, broken: string, value: string) => {
      const driver = Object.assign(new DatabaseError('canceling statement due to statement timeout', 100, 'error'), { severity: 'ERROR', code: '57014' });
      return withBrokenApp(a, b, broken, new DrizzleQueryError('select * from app_contents where updated_by = $1', [value], driver));
    },
  );

  given('the seeded apps repository where every adoption finds its referenced assets gone', async () => {
    const base = createMockAppsRepository();
    warnings = [];
    const starter = await base.findContent(FTM_ENGLISH_STARTER_ID);
    repository = {
      ...base,
      // The starter content as the previous release left it: not yet adopted.
      unsyncedContents: () => Promise.resolve(starter ? [starter] : []),
      insertContentVersion: () => Promise.resolve({ referencesGone: [{ path: 'a.b', refType: 'word', targetId: 'secret-target' }] }),
    };
  });

  when('the start-up sync runs', async () => {
    report = await startUpSync({
      repository,
      projectReferences: () => Promise.resolve(new Map()),
      logger: { info: () => undefined, warn: (msg, fields) => warnings.push({ msg, fields }) },
    });
  });

  then('the English starter should have no content version left', async () => {
    expect(await repository.listContentVersions(FTM_ENGLISH_STARTER_ID)).toEqual([]);
  });

  then(/^the report should name "(.*)" as failed and count (\d+) imported apps$/, (name: string, n: string) => {
    expect([report.failedApps, report.imported]).toEqual([[name], Number(n)]);
  });

  then(/^the report should count (\d+) adopted contents$/, (n: string) => {
    expect(report.adopted).toBe(Number(n));
  });

  then('a warning should name the skipped content and the number of gone references but none of its data', () => {
    const skipped = warnings.filter((w) => w.msg === 'start-up sync: a content was skipped, its referenced assets are gone');
    expect(skipped.length).toBeGreaterThan(0);
    for (const warning of skipped) {
      expect(Object.keys(warning.fields ?? {}).sort()).toEqual(['appId', 'contentId', 'gone']);
      expect(warning.fields?.['gone']).toBe(1);
    }
  });

  then(/^the app "(.*)" should have an active version$/, async (name: string) => {
    expect((await repository.findApp(ids.get(name) ?? ''))?.activeSchemaId).not.toBeNull();
  });

  then(/^a warning should have been logged for "(.*)"$/, (name: string) => {
    expect(warnings).toEqual([{ msg: 'start-up sync: an app could not be synced', fields: { appId: ids.get(name), err: { name: 'Error', message: 'disk on fire' } } }]);
  });

  then(/^the warning for "(.*)" should name "(.*)" and not contain "(.*)"$/, (name: string, errorName: string, text: string) => {
    const warning = warnings.find(({ fields }) => fields?.['appId'] === ids.get(name));
    expect((warning?.fields?.['err'] as { name?: unknown } | undefined)?.name).toBe(errorName);
    expect(JSON.stringify(warning)).not.toContain(text);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'apps.startup.service.feature'))], [steps]);
