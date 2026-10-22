import { randomUUID } from 'node:crypto';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { FTM_ENGLISH_STARTER_ID } from '../apps.fixtures';
import type { AppsRepository } from '../apps.repository';
import { createMockAppsRepository, mockPreviousRelease } from '../apps.repository.mock';
import { startUpSync, type StartUpSyncReport } from '../apps.startup';

const CLOSED = { 'x-schema-version': '1.0.0', type: 'object', additionalProperties: false, properties: {} };

const steps: StepDefinitions = ({ given, when, then }) => {
  let repository: AppsRepository;
  let report: StartUpSyncReport;
  let warnings: { msg: string; fields: Record<string, unknown> | undefined }[];
  const ids = new Map<string, string>();

  const legacyApp = async (name: string): Promise<void> => {
    const id = randomUUID();
    const at = new Date('2026-10-20T00:00:00.000Z');
    await repository.insertApp({ id, name, url: 'https://games.example.org/', schema: CLOSED, schemaVersion: '1.0.0', schemaFetchedAt: null, activeSchemaId: null, createdAt: at, updatedAt: at, createdBy: 'admin@curiouslearning.org' });
    ids.set(name, id);
  };

  given('the seeded apps repository', () => {
    repository = createMockAppsRepository();
    warnings = [];
  });

  given('the previous release deleted the English starter row', async () => {
    await mockPreviousRelease(repository).deleteContentRow(FTM_ENGLISH_STARTER_ID);
  });

  given(/^the seeded apps repository with two legacy apps "(.*)" and "(.*)", where reading "(.*)"'s contents fails$/, async (a: string, b: string, broken: string) => {
    const base = createMockAppsRepository();
    repository = base;
    warnings = [];
    await legacyApp(a);
    await legacyApp(b);
    repository = {
      ...base,
      unsyncedContents: (appId) => (appId === ids.get(broken) ? Promise.reject(new Error('disk on fire')) : base.unsyncedContents(appId)),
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

  then(/^the app "(.*)" should have an active version$/, async (name: string) => {
    expect((await repository.findApp(ids.get(name) ?? ''))?.activeSchemaId).not.toBeNull();
  });

  then(/^a warning should have been logged for "(.*)"$/, (name: string) => {
    expect(warnings).toEqual([{ msg: 'start-up sync: an app could not be synced', fields: { appId: ids.get(name), err: 'disk on fire' } }]);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'apps.startup.service.feature'))], [steps]);
