import { randomUUID } from 'node:crypto';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { AppError } from '@/shared/http/errors';
import { captureError, expectErrorNamed } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import type { AppsRepository } from '../apps.repository';
import { createMockAppsRepository } from '../apps.repository.mock';
import { createSchemaVersionsService } from '../apps.schema-versions.service';
import { createAppsService, type AppsService } from '../apps.service';

const ADMIN = 'admin@curiouslearning.org';
const NOW = new Date('2026-12-15T09:00:00.000Z');

/** A closed object schema: it imports as an object definition. */
const schemaAt = (version: string): Record<string, unknown> => ({
  'x-schema-version': version,
  type: 'object',
  additionalProperties: false,
  properties: { title: { type: 'string' } },
});

const steps: StepDefinitions = ({ given, when, then }) => {
  let base: AppsRepository;
  let service: AppsService;
  let thrown: unknown;
  /** Another admin's change, made once just after the service's own check reads (Git Issue #71). */
  let racing: { after: 'listApps' | 'findAppByEngine'; change: () => Promise<unknown> } | undefined;

  const raceAfter = async (read: 'listApps' | 'findAppByEngine'): Promise<void> => {
    if (racing?.after !== read) return;
    const { change } = racing;
    racing = undefined;
    await change();
  };

  const idOf = async (name: string): Promise<string> => {
    const app = (await base.listApps()).find((row) => row.name === name);
    if (!app) throw new Error(`No app "${name}"`);
    return app.id;
  };

  beforeEach(() => {
    base = createMockAppsRepository(
      { apps: [], contents: [], schemaVersions: [], activations: [], contentVersions: [], references: [] },
      { languageExists: () => Promise.resolve(true) },
    );
    racing = undefined;
    thrown = undefined;
    const repository: AppsRepository = {
      ...base,
      listApps: async () => {
        const listed = await base.listApps();
        await raceAfter('listApps');
        return listed;
      },
      findAppByEngine: async (engineSlug) => {
        const found = await base.findAppByEngine(engineSlug);
        await raceAfter('findAppByEngine');
        return found;
      },
    };
    const fetchSchema = (): Promise<Record<string, unknown>> => Promise.reject(new Error('no schema is fetched here'));
    service = createAppsService({
      repository,
      versions: createSchemaVersionsService({ repository, fetchSchema, now: () => NOW }),
      fetchSchema,
      languageExists: () => Promise.resolve(true),
      engineExists: (slug) => Promise.resolve(slug === 'ftm'),
      projectReferences: () => Promise.resolve(new Map()),
      now: () => NOW,
      generateId: randomUUID,
    });
  });

  given(/^the app "([^"]*)" with a schema at version "([^"]*)"$/, async (name: string, version: string) => {
    await service.createApp({ name, url: 'https://garden.example.org/', schema: schemaAt(version) }, ADMIN);
  });

  given(/^the app "([^"]*)"$/, async (name: string) => {
    await service.createApp({ name, url: 'https://orchard.example.org/' }, ADMIN);
  });

  given(/^another admin renames "([^"]*)" to "([^"]*)" just after the name is checked$/, async (from: string, to: string) => {
    const id = await idOf(from);
    racing = { after: 'listApps', change: () => base.updateApp(id, { name: to }) };
  });

  given(/^another admin links "([^"]*)" to the engine "([^"]*)" just after the link is checked$/, async (name: string, engineSlug: string) => {
    const id = await idOf(name);
    racing = { after: 'findAppByEngine', change: () => base.updateApp(id, { engineSlug }) };
  });

  when(/^an admin renames "([^"]*)" to "([^"]*)" with a schema at version "([^"]*)"$/, async (from: string, to: string, version: string) => {
    const id = await idOf(from);
    thrown = await captureError(async () => {
      await service.updateApp(id, { name: to, schema: schemaAt(version) }, ADMIN);
    });
  });

  when(/^an admin links "([^"]*)" to the engine "([^"]*)" with a schema at version "([^"]*)"$/, async (name: string, engineSlug: string, version: string) => {
    const id = await idOf(name);
    thrown = await captureError(async () => {
      await service.updateApp(id, { engineSlug, schema: schemaAt(version) }, ADMIN);
    });
  });

  then('it should fail as a conflict', () => {
    expectErrorNamed(thrown, 'ConflictError');
  });

  then(/^it should fail with the code "(.*)"$/, (code: string) => {
    expect(thrown).toBeInstanceOf(AppError);
    expect((thrown as AppError).code).toBe(code);
  });

  then(/^"([^"]*)" should still have (\d+) schema versions?$/, async (name: string, n: string) => {
    expect(await base.listSchemaVersions(await idOf(name))).toHaveLength(Number(n));
  });

  then(/^the app "([^"]*)" should have (\d+) schema versions?$/, async (name: string, n: string) => {
    expect(thrown).toBeUndefined();
    expect(await base.listSchemaVersions(await idOf(name))).toHaveLength(Number(n));
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'apps.update.service.feature'))], [steps]);
