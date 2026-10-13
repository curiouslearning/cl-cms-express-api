import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { captureError } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import type { AppsRepository } from '../apps.repository';
import { createMockAppsRepository } from '../apps.repository.mock';
import { SchemaFetchError } from '../apps.schema-fetcher';
import { createAppsService, type AppsService } from '../apps.service';
import type { App } from '../apps.types';

const schemaAt = (version: string): Record<string, unknown> => ({ 'x-schema-version': version, type: 'object' });

const steps: StepDefinitions = ({ given, when, then }) => {
  let clock: Date;
  let nextId: string;
  let repository: AppsRepository;
  let service: AppsService;
  let app: App;
  let served: Map<string, Record<string, unknown>>;
  let fetched: string[];
  let broken: Error | undefined;
  let thrown: unknown;
  const ids = new Map<string, string>();

  const fetchSchema = (url: string): Promise<Record<string, unknown>> => {
    fetched.push(url);
    if (broken) return Promise.reject(broken);
    const schema = served.get(url);
    return schema ? Promise.resolve(schema) : Promise.reject(new SchemaFetchError('HTTP 404'));
  };

  beforeEach(() => {
    repository = createMockAppsRepository({ apps: [], contents: [] });
    service = createAppsService({ repository, fetchSchema, now: () => clock, generateId: () => nextId });
    ids.clear();
    served = new Map();
    fetched = [];
    broken = undefined;
    thrown = undefined;
  });

  given(/^"(.*)" serves a schema at version "(.*)"$/, (url: string, version: string) => {
    served.set(url, schemaAt(version));
  });

  given(/^the fetcher breaks with "(.*)"$/, (message: string) => {
    broken = new Error(message);
  });

  when(/^"(.*)" creates the app "(.*)" without a schema$/, async (by: string, name: string) => {
    app = await service.createApp({ name, url: 'https://garden.example.org/' }, by);
  });

  when(/^"(.*)" tries to create the app "(.*)" without a schema$/, async (by: string, name: string) => {
    thrown = await captureError(() => service.createApp({ name, url: 'https://garden.example.org/' }, by));
  });

  when(/^an admin reloads the schema of the app "(.*)"$/, async (name: string) => {
    app = await service.reloadSchema(idOf(name));
  });

  then('no schema should have been fetched', () => {
    expect(fetched).toEqual([]);
  });

  then(/^the schema should have been fetched from "(.*)"$/, (url: string) => {
    expect(fetched).toEqual([url]);
  });

  then(/^the error "(.*)" should be passed on$/, (message: string) => {
    expect(thrown).toBe(broken);
    expect((thrown as Error).message).toBe(message);
  });

  then(/^the app should have the schema version "([^"]*)"$/, (version: string) => {
    expect(app.schemaVersion).toBe(version);
  });

  given(/^the clock reads "(.*)"$/, (iso: string) => {
    clock = new Date(iso);
  });

  given(/^the next id is "(.*)"$/, (id: string) => {
    nextId = id;
  });

  given(/^the app "(.*)" whose schema was fetched at "(.*)"$/, async (name: string, iso: string) => {
    const id = `70000000-0000-4000-8000-00000000000${String(ids.size + 1)}`;
    const at = new Date(iso);
    await repository.insertApp({
      id,
      name,
      url: 'https://games.example.org/',
      schema: schemaAt('1.0.0'),
      schemaVersion: '1.0.0',
      schemaFetchedAt: at,
      createdAt: at,
      updatedAt: at,
      createdBy: 'admin@curiouslearning.org',
    });
    ids.set(name, id);
  });

  const idOf = (name: string): string => {
    const id = ids.get(name);
    if (!id) throw new Error(`No app "${name}"`);
    return id;
  };

  when(/^"(.*)" creates the app "(.*)" with a schema at version "(.*)"$/, async (by: string, name: string, version: string) => {
    app = await service.createApp({ name, url: 'https://garden.example.org/', schema: schemaAt(version) }, by);
  });

  when(/^an admin gives the app "(.*)" a schema at version "(.*)"$/, async (name: string, version: string) => {
    app = await service.updateApp(idOf(name), { schema: schemaAt(version) });
  });

  when(/^an admin renames the app "(.*)" to "(.*)"$/, async (name: string, to: string) => {
    app = await service.updateApp(idOf(name), { name: to });
  });

  when(/^an admin changes nothing on the app "(.*)"$/, async (name: string) => {
    app = await service.updateApp(idOf(name), {});
  });

  then(/^the app should have the id "(.*)"$/, (id: string) => {
    expect(app.id).toBe(id);
  });

  then(/^the app should have been created and updated at "(.*)" by "(.*)"$/, (iso: string, by: string) => {
    expect([app.createdAt, app.updatedAt, app.createdBy]).toEqual([iso, iso, by]);
  });

  then(/^the app should have the schema version "(.*)" and no schema fetch time$/, (version: string) => {
    expect([app.schemaVersion, app.schemaFetchedAt]).toEqual([version, null]);
  });

  then(/^the app should have been updated at "(.*)"$/, (iso: string) => {
    expect(app.updatedAt).toBe(iso);
  });

  then(/^the app should have the schema fetch time "(.*)"$/, (iso: string) => {
    expect(app.schemaFetchedAt).toBe(iso);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'apps.service.feature'))], [steps]);
