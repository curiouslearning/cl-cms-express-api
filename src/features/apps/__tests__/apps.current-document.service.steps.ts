import { randomUUID } from 'node:crypto';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { AppError } from '@/shared/http/errors';
import { captureError } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import { definitionSchema, type Definition } from '../apps.definition';
import type { AppsRepository } from '../apps.repository';
import { createMockAppsRepository } from '../apps.repository.mock';
import { createSchemaVersionsService } from '../apps.schema-versions.service';
import { createAppsService, type AppsService, type ContentWriter, type PublicDocument } from '../apps.service';

const ADMIN = 'admin@curiouslearning.org';
const EDITOR: ContentWriter = { email: 'editor@curiouslearning.org', credential: 'session' };
const NOW = new Date('2026-12-31T09:00:00.000Z');
const LETTER = '10000000-0000-4000-8000-000000000001';
const BASE = 'https://cms.example.org';

/** A document with a title and one letter; the second version only adds an optional field. */
const definitionAt = (schemaVersion: string, extra: readonly object[] = []): Definition =>
  definitionSchema.parse({
    format: 'cms-definition/1',
    schemaVersion,
    root: {
      type: 'object',
      fields: [
        { key: 'title', required: true, node: { type: 'string' } },
        { key: 'letter', node: { type: 'reference', to: ['grapheme'] } },
        ...extra,
      ],
    },
  });

const steps: StepDefinitions = ({ given, when, then }) => {
  let repository: AppsRepository;
  let service: AppsService;
  let appId: string;
  let letter: string | undefined;
  let ids: Map<string, string>;
  let read: PublicDocument | undefined;
  let thrown: unknown;

  const idOf = (name: string): string => {
    const id = ids.get(name);
    if (id === undefined) throw new Error(`No document "${name}"`);
    return id;
  };

  const save = async (name: string, langCode: string, schemaRevision?: number): Promise<void> => {
    const input = { name, langCode, data: { title: name, letter: { type: 'grapheme', id: LETTER } }, ...(schemaRevision === undefined ? {} : { schemaRevision }) };
    ids.set(name, (await service.createContent(appId, input, EDITOR, BASE)).id);
  };

  const readCurrent = async (id: string): Promise<void> => {
    thrown = await captureError(async () => {
      read = await service.currentDocument(id);
    });
  };

  beforeEach(() => {
    ids = new Map();
    letter = undefined;
    read = undefined;
    thrown = undefined;
    repository = createMockAppsRepository(
      { apps: [], contents: [], schemaVersions: [], activations: [], contentVersions: [], references: [] },
      { languageExists: () => Promise.resolve(true) },
    );
    const fetchSchema = (): Promise<Record<string, unknown>> => Promise.reject(new Error('no schema is fetched here'));
    service = createAppsService({
      repository,
      versions: createSchemaVersionsService({ repository, fetchSchema, now: () => NOW }),
      fetchSchema,
      languageExists: () => Promise.resolve(true),
      engineExists: () => Promise.resolve(true),
      projectReferences: (_language, refs, base) =>
        Promise.resolve(
          new Map(
            refs.map((ref) => [
              `${ref.type}:${ref.id}`,
              letter === undefined
                ? { problem: 'not-found' as const }
                : { projection: { type: 'grapheme', id: ref.id, text: letter, audioUrl: `${base}/api/public/graphemes/a/audio` } },
            ]),
          ),
        ),
      now: () => NOW,
      generateId: randomUUID,
    });
  });

  given(/^an app linked to the engine "(.*)" whose documents point at a letter$/, async (engineSlug: string) => {
    appId = (await service.createApp({ name: 'Letters', url: 'https://letters.example.org/', definition: definitionAt('1.0.0'), engineSlug }, ADMIN)).id;
  });

  given(/^the library's letter (?:now )?reads "(.*)"$/, (text: string) => {
    letter = text;
  });

  given("the library's letter is gone", () => {
    letter = undefined;
  });

  given(/^the English documents "(.*)" and "(.*)" and the French document "(.*)"$/, async (one: string, two: string, french: string) => {
    await save(one, 'en');
    await save(two, 'en');
    await save(french, 'fr');
  });

  given(/^the English document "(.*)" is saved only for the schema version "(.*)", which is not active$/, async (name: string, schemaVersion: string) => {
    const definition = definitionAt(schemaVersion, [{ key: 'subtitle', node: { type: 'string' } }]);
    const { version } = await createSchemaVersionsService({
      repository,
      fetchSchema: () => Promise.reject(new Error('no schema is fetched here')),
      now: () => NOW,
    }).save(appId, { definition, baseRevision: 1 }, ADMIN, 'session');
    await save(name, 'en', version.revision);
  });

  when(/^I read the current document of "(.*)"$/, async (name: string) => {
    await readCurrent(idOf(name));
  });

  when('I read the current document of an unknown id', async () => {
    await readCurrent(randomUUID());
  });

  then(/^it should hold the letter "(.*)" at "(.*)", for schema version "(.*)"$/, (text: string, audioUrl: string, schemaVersion: string) => {
    expect(thrown).toBeUndefined();
    expect(read).toMatchObject({ document: { letter: { text, audioUrl } }, schemaVersion });
  });

  then(/^the public document of "(.*)" should still hold the letter "(.*)"$/, async (name: string, text: string) => {
    expect(await service.publicDocument(idOf(name))).toMatchObject({ document: { letter: { text } } });
  });

  then(/^"(.*)" should still have (\d+) version$/, async (name: string, n: string) => {
    expect(await repository.listContentVersions(idOf(name))).toHaveLength(Number(n));
  });

  then(/^it should be refused with (\d+) "([^"]*)"(?: naming "(.*)")?$/, (status: string, code: string, place: string | undefined) => {
    expect(thrown).toBeInstanceOf(AppError);
    expect(thrown).toMatchObject({ status: Number(status), code });
    if (place !== undefined) expect((thrown as AppError).details).toMatchObject([{ path: place }]);
  });

  then(/^the playable documents of "(.*)" in "(.*)" should be "(.*)"$/, async (engineSlug: string, langCode: string, names: string) => {
    const playable = await service.playableContents(engineSlug, langCode);
    expect(playable.map(({ name }) => name).join(', ')).toBe(names);
    expect(playable.map(({ id }) => id)).toEqual(playable.map(({ name }) => idOf(name)));
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'apps.current-document.service.feature'))], [steps]);
