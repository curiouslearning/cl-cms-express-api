import { randomUUID } from 'node:crypto';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { captureError, expectErrorNamed } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import { AppError } from '@/shared/http/errors';
import type { AppsRepository } from '../apps.repository';
import { createMockAppsRepository } from '../apps.repository.mock';
import { SchemaFetchError } from '../apps.schema-fetcher';
import { createSchemaVersionsService, type SchemaVersionsService } from '../apps.schema-versions.service';
import { createAppsService, type AppsService } from '../apps.service';
import type { App, AppContent } from '../apps.types';

/** The public API origin passed by the routes. */
const BASE = 'https://cms-api.example.org';

/** A closed object schema: it imports as an object definition (an open one would be refused as a raw root). */
const schemaAt = (version: string): Record<string, unknown> => ({
  'x-schema-version': version,
  type: 'object',
  additionalProperties: false,
  properties: { title: { type: 'string' } },
});

const steps: StepDefinitions = ({ given, when, then }) => {
  let clock: Date;
  let nextId: string;
  let repository: AppsRepository;
  let service: AppsService;
  let versions: SchemaVersionsService;
  let app: App;
  let served: Map<string, Record<string, unknown>>;
  let fetched: string[];
  let broken: Error | undefined;
  let thrown: unknown;
  let languages: string[];
  let content: AppContent;
  const ids = new Map<string, string>();

  const fetchSchema = (url: string): Promise<Record<string, unknown>> => {
    fetched.push(url);
    if (broken) return Promise.reject(broken);
    const schema = served.get(url);
    return schema ? Promise.resolve(schema) : Promise.reject(new SchemaFetchError('HTTP 404'));
  };

  beforeEach(() => {
    languages = ['en', 'fr'];
    repository = createMockAppsRepository({ apps: [], contents: [], schemaVersions: [], activations: [], contentVersions: [], references: [] }, { languageExists: (code) => Promise.resolve(languages.includes(code)) });
    versions = createSchemaVersionsService({ repository, fetchSchema, now: () => clock });
    service = createAppsService({
      repository,
      versions,
      fetchSchema,
      languageExists: (code) => Promise.resolve(code === 'en' || languages.includes(code)),
      engineExists: (slug) => Promise.resolve(slug === 'ftm' || slug === 'crwp'),
      projectReferences: () => Promise.resolve(new Map()),
      now: () => clock,
      generateId: () => {
        const id = nextId;
        nextId = randomUUID();
        return id;
      },
    });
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
    ids.set(name, app.id);
  });

  when(/^an admin tries to reload the schema of the app "(.*)"$/, async (name: string) => {
    thrown = await captureError(() => service.reloadSchema(idOf(name), 'admin@curiouslearning.org'));
  });

  then(/^the app should have no schema version and the status "(.*)"$/, (status: string) => {
    expect([app.schemaRevision, app.latestSchemaRevision, app.schemaStatus, app.schemaVersion]).toEqual([null, null, status, '']);
    expect(app.schemaProblems?.map((p) => p.code)).toEqual(['SCHEMA_MISSING']);
  });

  when(/^an admin reloads the schema of the app "(.*)"$/, async (name: string) => {
    app = await service.reloadSchema(idOf(name), 'admin@curiouslearning.org');
  });

  // Git Issue #73: the fetch time follows the version in force.
  when("an admin imports the app's schema from its URL and saves it as its first version", async () => {
    const imported = await versions.importSchema(app.id, { from: 'app-url' });
    const importedFrom = imported.sourceUrl === null ? { source: imported.source } : { source: imported.source, sourceUrl: imported.sourceUrl };
    await versions.save(app.id, { definition: imported.definition, baseRevision: null, importedFrom }, 'admin@curiouslearning.org', 'session');
    app = await service.getApp(app.id);
  });

  // Git Issue #83: only a person makes a schema version active, and a first version is active at once.
  when("a token tries to import the app's schema from its URL and save it as its first version", async () => {
    const imported = await versions.importSchema(app.id, { from: 'app-url' });
    thrown = await captureError(() => versions.save(app.id, { definition: imported.definition, baseRevision: null }, 'admin@curiouslearning.org', 'bearer'));
    app = await service.getApp(app.id);
  });

  then(/^the save should be refused with (\d+) "(.*)"$/, (status: string, text: string) => {
    expect(thrown).toBeInstanceOf(AppError);
    expect((thrown as AppError).status).toBe(Number(status));
    expect((thrown as AppError).message).toContain(text);
  });

  when(/^an admin activates revision (\d+) of the app "(.*)"$/, async (revision: string, name: string) => {
    await versions.activate(idOf(name), Number(revision), 'admin@curiouslearning.org');
    app = await service.getApp(idOf(name));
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

  given(/^the languages port knows only "(.*)"$/, (code: string) => {
    languages = [code];
  });

  given(/^the repository has lost the language "(.*)"$/, (code: string) => {
    // The service's port still says yes; the repository's atomic re-check says no.
    languages = languages.filter((known) => known !== code);
  });

  when(/^an editor tries to add the content "(.*)" in "(.*)" to the app "(.*)"$/, async (name: string, lang: string, appName: string) => {
    thrown = await captureError(() =>
      service.createContent(idOf(appName), { name, langCode: lang, data: {} }, { email: 'editor@curiouslearning.org', credential: 'session' }, BASE),
    );
  });

  given(/^"(.*)" added the content "(.*)" in "(.*)" to the app "(.*)"$/, async (by: string, name: string, lang: string, appName: string) => {
    content = await service.createContent(idOf(appName), { name, langCode: lang, data: {} }, { email: by, credential: 'session' }, BASE);
  });

  when(/^"(.*)" renames the content to "(.*)"$/, async (by: string, name: string) => {
    content = await service.updateContent(content.appId, content.id, { name }, { email: by, credential: 'session' }, BASE);
  });

  then(/^a (\w+) should be raised$/, (name: string) => {
    expectErrorNamed(thrown, name);
  });

  then(/^the app "(.*)" should have no contents$/, async (name: string) => {
    expect(await repository.listContents(idOf(name))).toEqual([]);
  });

  then(
    /^the content should be "(.*)", updated at "(.*)" by "(.*)" and stamped "(.*)"$/,
    (name: string, at: string, by: string, version: string) => {
      expect([content.name, content.updatedAt, content.updatedBy, content.schemaVersion]).toEqual([name, at, by, version]);
    },
  );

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
      activeSchemaId: null,
      engineSlug: null,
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
    ids.set(name, app.id);
  });

  when(/^an admin gives the app "(.*)" a schema at version "(.*)"$/, async (name: string, version: string) => {
    app = await service.updateApp(idOf(name), { schema: schemaAt(version) }, 'admin@curiouslearning.org');
  });

  when(/^an admin renames the app "(.*)" to "(.*)"$/, async (name: string, to: string) => {
    app = await service.updateApp(idOf(name), { name: to }, 'admin@curiouslearning.org');
  });

  when(/^an admin changes nothing on the app "(.*)"$/, async (name: string) => {
    app = await service.updateApp(idOf(name), {}, 'admin@curiouslearning.org');
  });

  // Spec 040 (T007): the engine read.
  let engineSchema: Awaited<ReturnType<AppsService['engineSchema']>>;

  given(/^an admin registers the app "([^"]*)" for the engine "([^"]*)" with a schema at version "([^"]*)"$/, async (name: string, engineSlug: string, version: string) => {
    app = await service.createApp({ name, url: 'https://garden.example.org/', schema: schemaAt(version), engineSlug }, 'admin@curiouslearning.org');
  });

  given("the app's active schema version can no longer be found", () => {
    // As if the app (and with it its versions) were deleted between the engine read's two reads.
    repository.findSchemaVersionById = () => Promise.resolve(undefined);
  });

  when(/^the gameplay data schema of the engine "(.*)" is read$/, async (engineSlug: string) => {
    engineSchema = await service.engineSchema(engineSlug);
  });

  then(/^it should name the app "(.*)" and have no schema$/, (name: string) => {
    expect([engineSchema.app?.name, engineSchema.schema]).toEqual([name, null]);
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
