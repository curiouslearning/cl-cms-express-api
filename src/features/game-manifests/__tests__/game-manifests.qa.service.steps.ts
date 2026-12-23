import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { ContentItemRecord } from '@/features/content-items';
import { assertContentKey } from '@/features/v2-format';
import { AppError } from '@/shared/http/errors';
import { createMemoryObjectStore, type ObjectStore } from '@/shared/storage/object-store';
import { featurePath } from '@test/support/test-app';
import type { GameManifestEntryRecord, GameManifestRecord, StoredGameManifest } from '../game-manifests.repository';
import { assertQaRoot, createQaLocation, type QaLocation } from '../game-manifests.qa';
import { entryOf, inputsOf, list, packRecord } from './game-manifests.test-data';

const NOW = new Date('2026-12-19T09:00:00.000Z');

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let objects: ObjectStore;
  let written: string[];
  let qa: QaLocation;
  let stored: StoredGameManifest;
  let inQa: GameManifestRecord[];
  let packs: ContentItemRecord[];
  let raised: unknown;

  const build = (): void => {
    qa = createQaLocation({
      objects: {
        putBytes: (key, bytes, type, options) => {
          written.push(key);
          return objects.putBytes(key, bytes, type, options);
        },
        delete: (key) => objects.delete(key),
      },
      language: (code) =>
        Promise.resolve(
          code === 'sw'
            ? { code, status: 'draft', displayName: 'Swahili', displayNameNative: 'Kiswahili', languageInEnglishName: 'Swahili', script: 'Latin', direction: 'ltr' as const }
            : undefined,
        ),
      slots: () => Promise.resolve(inputsOf(packs)),
      inQa: () => Promise.resolve(inQa),
      now: () => NOW,
    });
  };

  const attempt = async (run: () => Promise<unknown>): Promise<void> => {
    raised = undefined;
    try {
      await run();
    } catch (error: unknown) {
      raised = error;
    }
  };

  const json = async (key: string): Promise<Record<string, unknown>> => {
    const object = await objects.get(key);
    if (!object) throw new Error(`The content store has no ${key}`);
    return JSON.parse(Buffer.from(object.bytes).toString('utf8')) as Record<string, unknown>;
  };

  given(/^the language "(.*)" \((.*)\), still a draft$/, () => {
    objects = createMemoryObjectStore({}, { assertKey: assertContentKey });
    written = [];
    inQa = [];
    build();
  });

  and(/^the ready packs of Feed The Monster and The Cat in "(.*)"$/, (lang: string) => {
    // The v2 format wants a real SHA-256 for an icon.
    packs = [
      { kind: 'engine', engine: 'ftm', version: '1' },
      { kind: 'lang', engine: 'ftm', lang, version: '1' },
      { kind: 'engine', engine: 'crwp', version: '1' },
      { kind: 'core', engine: 'crwp', book: 'the-cat', version: '1' },
      { kind: 'lang', engine: 'crwp', book: 'the-cat', lang, version: '1' },
    ].map((row) => {
      const item = packRecord(row);
      return item.iconSha256 === null ? item : { ...item, iconSha256: 'a'.repeat(64) };
    });
  });

  and(/^the manifest "(.*)" of "(.*)", a study named "(.*)" at version (\d+), holding "(.*)"$/, (id: string, code: string, name: string, version: string, keys: string) => {
    const at = new Date('2026-12-18T10:00:00.000Z');
    stored = {
      manifest: { id, purpose: 'study', state: 'qa', langCode: code, name, description: '', version: Number(version), createdAt: at, createdBy: 'e@x', updatedAt: at, updatedBy: 'e@x' },
      entries: list(keys).map((key, index): GameManifestEntryRecord => entryOf(id, code, { appKey: key }, index)),
    };
  });

  given(/^every game of "(.*)" is switched off$/, () => {
    stored = { ...stored, entries: stored.entries.map((entry) => ({ ...entry, enabled: false })) };
  });

  given('the content store fails to write', () => {
    objects.putBytes = () => Promise.reject(new Error('bucket down'));
  });

  given(/^the manifests in QA are "(.*)"$/, (ids: string) => {
    inQa = list(ids).map((id) => (id === stored.manifest.id ? stored.manifest : { ...stored.manifest, id }));
  });

  when(/^the QA location writes "(.*)"$/, () => attempt(() => qa.write(stored)));
  given(/^"(.*)" is written to the QA location$/, async () => {
    await qa.write(stored);
  });
  when(/^the QA location removes "(.*)"$/, async (id: string) => {
    await qa.remove(id);
  });
  when('the QA index is rewritten', async () => {
    await qa.refreshIndex();
  });

  then(/^the content store should hold "(.*)" typed "(.*)" with Cache-Control "(.*)"$/, async (key: string, type: string, cacheControl: string) => {
    expect(raised).toBeUndefined();
    expect(await objects.get(key)).toMatchObject({ contentType: type, cacheControl });
  });

  then(/^the content store should not hold "(.*)"$/, async (key: string) => {
    expect(await objects.exists(key)).toBe(false);
  });

  and(/^the QA file of "(.*)" should be a v2 language file of "(.*)" at revision (\d+) listing "(.*)"$/, async (id: string, code: string, revision: string, appIds: string) => {
    const file = await json(`static/qa/manifests/${id}.json`);
    expect(file).toMatchObject({ schemaVersion: 2, revision: Number(revision), langCode: code });
    expect((file['apps'] as { id: string }[]).map((app) => app.id)).toEqual(list(appIds));
    expect(file['assets']).toBeUndefined();
  });

  and(/^nothing under "(.*)" should have been written$/, async (prefix: string) => {
    expect(written.filter((key) => key.startsWith(prefix))).toEqual([]);
    expect(await objects.list(prefix)).toEqual([]);
  });

  then(/^the QA index should list "(.*)" at "(.*)" with the version (\d+), updated at 09:00$/, async (id: string, path: string, version: string) => {
    expect(await json('static/qa/index.json')).toEqual({
      updatedAt: NOW.toISOString(),
      manifests: [{ id, purpose: 'study', langCode: 'sw', name: 'Reading study', version: Number(version), path }],
    });
  });

  then('the QA index should list nothing', async () => {
    expect(await json('static/qa/index.json')).toEqual({ updatedAt: NOW.toISOString(), manifests: [] });
  });

  then(/^it should raise the refusal "(.*)"$/, (code: string) => {
    expect(raised).toBeInstanceOf(AppError);
    expect(raised).toMatchObject({ status: 422, code });
  });

  then(/^it should raise a (\d+) "(.*)"$/, (status: string, code: string) => {
    expect(raised).toBeInstanceOf(AppError);
    expect(raised).toMatchObject({ status: Number(status), code });
  });

  then(/^the QA root "(.*)" should be (taken|refused)$/, (root: string, answer: string) => {
    const check = (): void => {
      assertQaRoot(root);
    };
    if (answer === 'taken') expect(check).not.toThrow();
    else expect(check).toThrow(/QA root/u);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'game-manifests.qa.service.feature'))], [steps]);
