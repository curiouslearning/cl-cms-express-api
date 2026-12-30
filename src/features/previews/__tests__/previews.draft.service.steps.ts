import { runInNewContext } from 'node:vm';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { createMockContentItemsRepository } from '@/features/content-items';
import { createMockEnginesRepository } from '@/features/engines';
import type { ChosenPack, LanguageApp } from '@/features/language-apps';
import { createMockLanguagesRepository } from '@/features/languages';
import { AppError, UnprocessableEntityError } from '@/shared/http/errors';
import { createMemoryObjectStore } from '@/shared/storage/object-store';
import { captureError } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import { STORAGE_STAND_IN } from '../previews.html';
import { createMockPreviewsRepository } from '../previews.repository.mock';
import { createPreviewsService, type PreviewsService } from '../previews.service';
import type { DraftPreview } from '../previews.types';

const ENGINE_PACK = 'c0000000-0000-4000-8000-000000000002';
const LANG_PACK = 'c0000000-0000-4000-8000-000000000003';

const packOf = (kind: ChosenPack['kind'], id: string): ChosenPack => ({ kind, id, version: 1, size: 100 });

const appOf = (appKey: string, packs: ChosenPack[]): LanguageApp => {
  const [engineSlug = '', bookSlug = null] = appKey.split(':');
  return {
    appKey,
    appId: `${appKey}::en`,
    engineSlug,
    bookSlug,
    state: 'on',
    title: 'Feed The Monster',
    defaultTitle: 'Feed The Monster',
    isDefaultTitle: true,
    order: 1,
    packs,
    icon: null,
    engine: null,
    problems: [],
    visible: true,
  };
};

const steps: StepDefinitions = ({ given, when, then }) => {
  let clock: Date;
  let service: PreviewsService;
  let apps: LanguageApp[];
  let documents: { id: string; name: string }[];
  let libraryState: number;
  /** The names of the documents whose references do not resolve. */
  let broken: string[];
  let preview: DraftPreview | undefined;
  let token: string;
  let thrown: unknown;

  beforeEach(() => {
    clock = new Date('2026-12-31T09:00:00.000Z');
    apps = [];
    documents = [];
    libraryState = 1;
    broken = [];
    preview = undefined;
    thrown = undefined;
    service = createPreviewsService({
      repository: createMockPreviewsRepository(),
      contentItems: createMockContentItemsRepository(),
      engines: createMockEnginesRepository(),
      languages: createMockLanguagesRepository(),
      objects: createMemoryObjectStore(),
      drafts: {
        apps: () => Promise.resolve(apps),
        contents: () => Promise.resolve(documents),
        document: (contentId) => {
          const name = documents.find(({ id }) => id === contentId)?.name ?? 'none';
          if (broken.includes(name)) return Promise.reject(new UnprocessableEntityError('CONTENT_INVALID', `Content "${name}" has 1 reference problem`));
          return Promise.resolve({ document: { is: `${name}, library state ${String(libraryState)}` }, schemaVersion: '1.0.0' });
        },
      },
      now: () => clock,
    });
  });

  const create = async (appKey: string, langCode: string, contentId?: string): Promise<void> => {
    thrown = await captureError(async () => {
      preview = await service.createDraft({ langCode, appKey, contentId });
      token = preview.token;
    });
  };

  given('the English app "ftm" with its engine and language packs', () => {
    apps = [appOf('ftm', [packOf('engine', ENGINE_PACK), packOf('lang', LANG_PACK)])];
  });

  given(/^its documents "(.*)" and "(.*)"$/, (one: string, two: string) => {
    documents = [one, two].map((name) => ({ id: `id-of-${name}`, name }));
  });

  given('the English app "ftm:the-cat" without its book\'s pack', () => {
    apps = [appOf('ftm:the-cat', [packOf('engine', ENGINE_PACK), packOf('lang', LANG_PACK)])];
  });

  // One step for the whole outline: jest-cucumber binds an outline's steps by its first example.
  given(/^(nothing else|the app has no engine pack|the pinned language pack is gone|the app has no document|no reference resolves)$/, (state: string) => {
    if (state === 'the app has no engine pack') apps = [appOf('ftm', [packOf('lang', LANG_PACK)])];
    if (state === 'the pinned language pack is gone') apps = [appOf('ftm', [packOf('engine', ENGINE_PACK), packOf('lang', 'gone')])];
    if (state === 'the app has no document') documents = [];
    if (state === 'no reference resolves') broken = ['Letters', 'Words'];
  });

  given('the document "Letters" has a reference that does not resolve', () => {
    broken = ['Letters'];
  });

  given(/^a draft preview of "(.*)" in "(.*)" playing "(.*)"$/, async (appKey: string, langCode: string, name: string) => {
    await create(appKey, langCode, `id-of-${name}`);
    expect(thrown).toBeUndefined();
  });

  given('a preview of the uploaded English pack', async () => {
    token = (await service.create(LANG_PACK, 'production')).token;
  });

  when(/^a draft preview of "(.*)" in "(.*)" is created$/, async (appKey: string, langCode: string) => {
    await create(appKey, langCode);
  });

  when('a draft preview of "ftm" in "en" is created with a document it does not list', async () => {
    await create('ftm', 'en', 'id-of-another');
  });

  when('the library changes', () => {
    libraryState += 1;
  });

  when('30 minutes pass', () => {
    clock = new Date(clock.getTime() + 30 * 60 * 1000);
  });

  then(/^its entry query should be "(.*)"$/, (query: string) => {
    expect(thrown).toBeUndefined();
    expect(preview?.entryQuery).toBe(query.replace('{token}', token));
    expect(preview?.entryUrl).toBe(`/api/previews/${token}/${preview?.entryQuery ?? ''}`);
  });

  then(/^it should play "(.*)" and offer "(.*)"$/, (name: string, names: string) => {
    expect(preview?.content).toEqual({ id: `id-of-${name}`, name });
    expect(preview?.contents.map((content) => content.name).join(', ')).toBe(names);
  });

  then(/^its packs should be "(.*)", the versions of the app list$/, async (names: string) => {
    expect(preview?.zips.map(({ name }) => name).join(', ')).toBe(names);
    expect((await service.find(token))?.zips.map(({ itemId }) => itemId)).toEqual([ENGINE_PACK, LANG_PACK]);
  });

  then(/^its document should be "(.*)"$/, async (is: string) => {
    expect(await service.draftDocument(token)).toEqual({ document: { is }, schemaVersion: '1.0.0' });
  });

  then('its document should be refused as not found', async () => {
    expect(await captureError(() => service.draftDocument(token))).toMatchObject({ status: 404 });
  });

  then('it should have no document', async () => {
    expect(await service.draftDocument(token)).toBeUndefined();
  });

  then(/^it should be refused with (\d+), mentioning "(.*)"$/, (status: string, text: string) => {
    expect(thrown).toBeInstanceOf(AppError);
    expect((thrown as AppError).status).toBe(Number(status));
    expect((thrown as AppError).message).toContain(text);
  });

  const script = STORAGE_STAND_IN.replace(/^<script>/, '').replace(/<\/script>$/, '');
  let page: Record<string, unknown>;

  when('the stand-in runs in a page whose storage is refused', () => {
    page = {};
    for (const name of ['localStorage', 'sessionStorage']) {
      Object.defineProperty(page, name, {
        configurable: true,
        get: () => {
          throw new Error('SecurityError');
        },
      });
    }
    runInNewContext(script, { window: page });
  });

  then('the page can store, count, read back and remove a value', () => {
    for (const name of ['localStorage', 'sessionStorage']) {
      const storage = page[name] as Storage;
      expect(storage.getItem('level')).toBeNull();
      storage.setItem('level', 3 as unknown as string);
      expect([storage.length, storage.key(0), storage.getItem('level')]).toEqual([1, 'level', '3']);
      storage.removeItem('level');
      expect(storage.getItem('level')).toBeNull();
      storage.setItem('level', '4');
      storage.clear();
      expect(storage.length).toBe(0);
    }
  });

  when('the stand-in runs in a page whose storage works', () => {
    page = { localStorage: 'its own', sessionStorage: 'its own' };
    runInNewContext(script, { window: page });
  });

  then('the page keeps its own storage', () => {
    expect([page['localStorage'], page['sessionStorage']]).toEqual(['its own', 'its own']);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'previews.draft.service.feature'))], [steps]);
