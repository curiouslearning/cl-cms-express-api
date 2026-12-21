import { randomUUID } from 'node:crypto';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { captureError, expectErrorNamed } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import { importJsonSchema } from '../apps.import';
import { SchemaFileError } from '../apps.package';
import type { SchemaProposalsRepository } from '../apps.proposals.repository';
import { createMockSchemaProposalsRepository } from '../apps.proposals.repository.mock';
import { createSchemaProposalsService, type SchemaPackageOutcome, type SchemaProposalsService } from '../apps.proposals.service';
import type { AppsRepository } from '../apps.repository';
import { createMockAppsRepository } from '../apps.repository.mock';
import { createSchemaVersionsService } from '../apps.schema-versions.service';
import { createAppsService, type AppsService } from '../apps.service';
import type { SchemaProposal } from '../apps.types';

const ADMIN = 'admin@curiouslearning.org';
const NOW = new Date('2026-12-21T09:00:00.000Z');

/** A closed object schema: it imports as an object definition. */
const schemaAt = (version: string, title: Record<string, unknown> = { type: 'string' }): Record<string, unknown> => ({
  'x-schema-version': version,
  type: 'object',
  additionalProperties: false,
  properties: { title },
});

const definitionAt = (version: string) => {
  const imported = importJsonSchema(schemaAt(version));
  if (!imported.ok) throw new Error(imported.reason);
  return imported.definition;
};

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let apps: AppsRepository;
  let appsService: AppsService;
  let proposals: SchemaProposalsRepository;
  let service: SchemaProposalsService;
  let file: () => Promise<Record<string, unknown> | undefined>;
  let reads: number;
  let save: (() => Promise<SchemaPackageOutcome>) | undefined;
  let outcome: SchemaPackageOutcome | undefined;
  let proposal: SchemaProposal | undefined;
  let thrown: unknown;
  let logged: { msg: string; fields: Record<string, unknown> | undefined }[];

  const idOf = async (name: string): Promise<string> => {
    const app = (await apps.listApps()).find((row) => row.name === name);
    if (!app) throw new Error(`No app "${name}"`);
    return app.id;
  };

  beforeEach(() => {
    apps = createMockAppsRepository(
      { apps: [], contents: [], schemaVersions: [], activations: [], contentVersions: [], references: [] },
      { languageExists: () => Promise.resolve(true) },
    );
    proposals = createMockSchemaProposalsRepository();
    const fetchSchema = (): Promise<Record<string, unknown>> => Promise.reject(new Error('no schema is fetched here'));
    const versions = createSchemaVersionsService({ repository: apps, fetchSchema, now: () => NOW });
    appsService = createAppsService({
      repository: apps,
      versions,
      fetchSchema,
      languageExists: () => Promise.resolve(true),
      engineExists: () => Promise.resolve(true),
      projectReferences: () => Promise.resolve(new Map()),
      now: () => NOW,
      generateId: randomUUID,
    });
    reads = 0;
    file = () => Promise.resolve(undefined);
    save = undefined;
    outcome = undefined;
    proposal = undefined;
    thrown = undefined;
    logged = [];
    const build = (): SchemaProposalsService =>
      createSchemaProposalsService({
        proposals: {
          find: (appId) => proposals.find(appId),
          put: (row) => proposals.put(row),
          remove: (appId, contentItemId) => proposals.remove(appId, contentItemId),
        },
        apps,
        versions,
        readSchemaFile: () => {
          reads += 1;
          return file();
        },
        now: () => NOW,
        logger: { warn: (msg, fields) => logged.push({ msg, fields }) },
      });
    service = build();
  });

  given(/^the app "(.*)" linked to the engine "(.*)" with a schema at version "(.*)"$/, async (name: string, engineSlug: string, version: string) => {
    await appsService.createApp({ name, url: 'https://garden.example.org/', engineSlug, schema: schemaAt(version) }, ADMIN);
  });

  given(/^the engine "(.*)" with no linked app$/, async (engineSlug: string) => {
    expect(await apps.findAppByEngine(engineSlug)).toBeUndefined();
  });

  given(/^"(.*)" has the proposal of upload "(.*?)"(?: of the engine "(.*)")? at version "(.*)"$/, async (name: string, itemId: string, engineSlug: string | undefined, version: string) => {
    await proposals.put({
      appId: await idOf(name),
      contentItemId: itemId,
      engineSlug: engineSlug ?? 'garden',
      definition: definitionAt(version),
      warnings: [],
      uploadedBy: 'dev@curiouslearning.org',
      createdAt: NOW,
    });
  });

  given(/^the engine ZIP carries (.*)$/, (what: string) => {
    const version = /^a schema at version "(.*)"$/.exec(what)?.[1];
    const pattern = /^a schema whose pattern "(.*)" is unsafe$/.exec(what)?.[1];
    const refused = /^a schema file the reader refuses as "(.*)"$/.exec(what)?.[1];
    if (version !== undefined) file = () => Promise.resolve(schemaAt(version));
    else if (pattern !== undefined) file = () => Promise.resolve(schemaAt('1.1.0', { type: 'string', pattern }));
    else if (refused !== undefined) file = () => Promise.reject(new SchemaFileError(`content-schema.json is ${refused}`));
    else if (what === 'a schema the import refuses') file = () => Promise.resolve({ type: 'string' });
    else if (what === 'no schema file') file = () => Promise.resolve(undefined);
    else throw new Error(`Unknown file: ${what}`);
  });

  given('the proposals store fails', () => {
    proposals.put = () => Promise.reject(new Error('the store is down'));
  });

  const open = async (itemId: string, engineSlug: string, by: string): Promise<void> => {
    save = await service.openPackage({ engineSlug, itemId, zipPath: '/tmp/engine.zip', uploadedBy: by });
  };

  when(/^upload "(.*)" of the engine "(.*)" by "(.*)" is opened$/, open);

  when(/^upload "(.*)" of the engine "(.*)" by "(.*)" is opened and saved$/, async (itemId: string, engineSlug: string, by: string) => {
    await open(itemId, engineSlug, by);
    outcome = await save?.();
  });

  when("the upload's save step runs", async () => {
    outcome = await save?.();
  });

  then('the schema file should have been read once', () => {
    expect(reads).toBe(1);
  });

  then(/^the outcome should be "(proposed|unchanged)" for "(.*?)"(?: at revision (\d+))?$/, async (kind: string, name: string, revision?: string) => {
    const appId = await idOf(name);
    expect(outcome).toEqual(kind === 'proposed' ? { outcome: kind, appId } : { outcome: kind, appId, revision: Number(revision) });
  });

  then(/^the outcome should be "(unlinked|none)"$/, (kind: string) => {
    expect(outcome).toEqual({ outcome: kind });
  });

  then(/^the outcome should be "(invalid|error)" with a message containing "(.*)"$/, (kind: string, text: string) => {
    expect(outcome?.outcome).toBe(kind);
    expect(outcome && 'message' in outcome ? outcome.message : '').toContain(text);
  });

  then(/^the outcome should be "error" with the message "(.*)"$/, (message: string) => {
    expect(outcome).toEqual({ outcome: 'error', message });
  });

  and(/^the failure should be logged for upload "(.*)" of the engine "(.*)" as "(.*)"$/, (itemId: string, engineSlug: string, message: string) => {
    expect(logged).toEqual([
      { msg: 'content-schema.json could not be kept as a proposal', fields: { engineSlug, contentItemId: itemId, err: { name: 'Error', message } } },
    ]);
  });

  then(
    /^"(.*)" should have the proposal of upload "(.*)" of the engine "(.*)" at version "(.*)" by "(.*)"$/,
    async (name: string, itemId: string, engineSlug: string, version: string, by: string) => {
      const appId = await idOf(name);
      expect(await proposals.find(appId)).toEqual({
        appId,
        contentItemId: itemId,
        engineSlug,
        definition: definitionAt(version),
        warnings: [],
        uploadedBy: by,
        createdAt: NOW,
      });
    },
  );

  then(/^"(.*)" should have no proposal$/, async (name: string) => {
    expect(await proposals.find(await idOf(name))).toBeUndefined();
  });

  and(/^"(.*)" should still have (\d+) schema versions?$/, async (name: string, count: string) => {
    expect(await apps.listSchemaVersions(await idOf(name))).toHaveLength(Number(count));
  });

  when(/^the proposal of "(.*)" is read$/, async (name: string) => {
    const appId = await idOf(name);
    thrown = await captureError(async () => {
      proposal = await service.get(appId);
    });
  });

  when('the proposal of an unknown app is read', async () => {
    thrown = await captureError(async () => {
      proposal = await service.get(randomUUID());
    });
  });

  when(/^the proposal of upload "(.*)" of "(.*)" is dismissed$/, async (itemId: string, name: string) => {
    const appId = await idOf(name);
    thrown = await captureError(() => service.dismiss(appId, itemId));
  });

  then(
    /^the proposal should be an "(.*)" import of version "(.*)" from upload "(.*)" of the engine "(.*)", checked ok$/,
    async (source: string, version: string, itemId: string, engineSlug: string) => {
      expect(thrown).toBeUndefined();
      expect(proposal).toMatchObject({
        appId: await idOf('Garden'),
        contentItemId: itemId,
        engineSlug,
        uploadedBy: 'dev@curiouslearning.org',
        createdAt: NOW.toISOString(),
        source,
        sourceUrl: null,
        ok: true,
        errors: [],
        definition: definitionAt(version),
      });
      expect(proposal?.compiled).not.toBeNull();
      expect(proposal?.versionSuggestion).toBeDefined();
    },
  );

  then(/^it should fail as a conflict "(.*)" naming upload "(.*)"$/, (code: string, itemId: string) => {
    expect(thrown).toMatchObject({ status: 409, code, details: { contentItemId: itemId } });
  });

  then('it should fail as not found', () => {
    expectErrorNamed(thrown, 'NotFoundError');
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'apps.proposals.service.feature'))], [steps]);
