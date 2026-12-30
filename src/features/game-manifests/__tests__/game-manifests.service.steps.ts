import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { ContentItemRecord } from '@/features/content-items';
import { AppError } from '@/shared/http/errors';
import { captureError, expectErrorNamed } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import type { GameManifestsRepository, ManifestGroup } from '../game-manifests.repository';
import { createMockGameManifestsRepository } from '../game-manifests.repository.mock';
import { createGameManifestsService, type GameManifestsService } from '../game-manifests.service';
import type { GameManifest, GameManifestCheck, GameManifestEntry, GameManifestPackKind, GameManifestPurpose, GameManifestSummary } from '../game-manifests.types';
import { entryOf, inputsOf, list, packId, packRecord } from './game-manifests.test-data';

const at = (time: string): Date => new Date(`2026-12-16T${time}:00.000Z`);

/** The packs of the spec's worked example, all ready. */
const EXAMPLE = [
  { kind: 'engine', engine: 'ftm', version: '11' },
  { kind: 'engine', engine: 'ftm', version: '12' },
  { kind: 'lang', engine: 'ftm', lang: 'sw', version: '1' },
  { kind: 'lang', engine: 'ftm', lang: 'sw', version: '3' },
  { kind: 'engine', engine: 'crwp', version: '1' },
  { kind: 'engine', engine: 'crwp', version: '4' },
  { kind: 'core', engine: 'crwp', book: 'the-cat', version: '1' },
  { kind: 'core', engine: 'crwp', book: 'the-cat', version: '2' },
  { kind: 'lang', engine: 'crwp', book: 'the-cat', lang: 'sw', version: '1' },
  { kind: 'lang', engine: 'crwp', book: 'the-cat', lang: 'sw', version: '7' },
  { kind: 'core', engine: 'crwp', book: 'the-dog', version: '1' },
  { kind: 'lang', engine: 'crwp', book: 'the-dog', lang: 'sw', version: '1' },
  { kind: 'lang', engine: 'crwp', book: 'the-dog', lang: 'sw', version: '2' },
];

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let repository: GameManifestsRepository;
  let groupsOf = new Map<string, ManifestGroup[]>();
  let service: GameManifestsService;
  let languages = new Map<string, string>();
  let packs: ContentItemRecord[] = [];
  let clock = at('10:42');
  let answer: GameManifest | undefined;
  let raised: unknown;
  let ids = 0;
  let checks = new Map<string, GameManifestCheck['status']>();
  let checkCalls: string[] = [];
  let broken: string | undefined;

  const build = (): void => {
    service = createGameManifestsService({
      repository,
      language: (code) => {
        const status = languages.get(code);
        return Promise.resolve(status === undefined ? undefined : { code, displayName: code.toUpperCase(), status });
      },
      slots: () => Promise.resolve(inputsOf(packs)),
      findItem: (id) => Promise.resolve(packs.find((item) => item.id === id)),
      // The language assets' batch check: one call (one library read) for the games; a game whose check cannot run is
      // check-failed, and `broken` makes the whole call fail.
      checkApps: (apps, langCode) => {
        checkCalls.push(`${apps.map((app) => app.appKey).join(', ')} in ${langCode}`);
        if (broken !== undefined) return Promise.reject(new Error(broken));
        return Promise.resolve(
          apps.map((app): GameManifestCheck => {
            const status = checks.get(app.appKey);
            return status === undefined ? { status: 'check-failed', message: 'library unreachable' } : { status, message: null };
          }),
        );
      },
      now: () => clock,
      newId: () => `m-${String((ids += 1))}`,
    });
  };

  const attempt = async (run: () => Promise<unknown>): Promise<void> => {
    raised = undefined;
    answer = undefined;
    try {
      answer = (await run()) as GameManifest | undefined;
    } catch (error: unknown) {
      raised = error;
    }
  };

  given(/^the languages "(.*)" active, "(.*)" active and "(.*)" retired$/, (a: string, b: string, c: string) => {
    languages = new Map([
      [a, 'active'],
      [b, 'active'],
      [c, 'retired'],
    ]);
    repository = createMockGameManifestsRepository({ manifests: [], entries: [] }, { groupsListing: (id) => Promise.resolve(groupsOf.get(id) ?? []) });
    groupsOf = new Map();
    clock = at('10:42');
    ids = 0;
    build();
  });

  and('the ready packs of the example', () => {
    packs = EXAMPLE.map((row) => packRecord(row));
  });

  and(/^the language manifest "(.*)" of "(.*)" holds "(.*)"$/, async (id: string, code: string, keys: string) => {
    const pins: Record<string, Record<string, string>> = {
      ftm: { engine: 'engine-ftm-v11', core: '-', lang: 'lang-ftm-sw-v3' },
      'crwp:the-cat': { engine: 'engine-crwp-v4', core: 'core-crwp-the-cat-v2', lang: 'lang-crwp-the-cat-sw-v7' },
    };
    await repository.insert({
      manifest: {
        id,
        purpose: 'language',
        state: 'production',
        langCode: code,
        name: 'Swahili',
        description: '',
        version: 1,
        createdAt: at('09:00'),
        createdBy: 'system',
        updatedAt: at('09:00'),
        updatedBy: 'system',
      },
      entries: list(keys).map((key, index) => entryOf(id, code, { appKey: key, ...pins[key] }, index)),
    });
  });

  when(
    /^"(.*)" creates a "(.*)" manifest "(.*)" for "(.*)" described "(.*)"$/,
    async (by: string, purpose: string, name: string, code: string, description: string) => {
      await attempt(() => service.create({ purpose: purpose as GameManifestPurpose, langCode: code, name, description }, by));
      expect(raised).toBeUndefined();
    },
  );

  then(
    /^the answer should be the manifest "(.*)" of purpose "(.*)" for "(.*)" named "(.*)" at version (\d+)$/,
    (id: string, purpose: string, langCode: string, name: string, version: string) => {
      expect(raised).toBeUndefined();
      expect(answer).toMatchObject({ id, purpose, langCode, name, version: Number(version) });
    },
  );

  and(/^the answer should have no games and the available games "(.*)"$/, (keys: string) => {
    expect(answer?.entries).toEqual([]);
    expect(answer?.available.map((game) => game.appKey)).toEqual(list(keys));
  });

  and(/^the answer should be created and updated by "(.*)" at (\S+)$/, (by: string, time: string) => {
    expect(answer).toMatchObject({ createdBy: by, updatedBy: by, createdAt: at(time).toISOString(), updatedAt: at(time).toISOString() });
  });

  and(/^the answer should be updated by "(.*)" at (\S+)$/, (by: string, time: string) => {
    expect(answer).toMatchObject({ updatedBy: by, updatedAt: at(time).toISOString() });
  });

  and(/^the answer should be described "(.*)"$/, (description: string) => {
    expect(answer?.description).toBe(description);
  });

  and(/^the manifests of "(.*)" should be "(.*)"$/, async (code: string, idsText: string) => {
    expect((await service.list({ langCode: code })).map((row) => row.id)).toEqual(list(idsText));
  });

  and(/^creating a "(.*)" manifest for "(.*)" should raise a NotFoundError$/, async (purpose: string, code: string) => {
    expectErrorNamed(await captureError(() => service.create({ purpose: purpose as GameManifestPurpose, langCode: code, name: 'X' }, 'e@x.org')), 'NotFoundError');
  });

  and(/^creating a "(.*)" manifest for "(.*)" should raise the (?:conflict|refusal) "(.*)"$/, async (purpose: string, code: string, errorCode: string) => {
    const error = await captureError(() => service.create({ purpose: purpose as GameManifestPurpose, langCode: code, name: 'X' }, 'e@x.org'));
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe(errorCode);
  });

  when(/^"(.*)" renames "(.*)" to "(.*)" at (\S+)$/, async (by: string, id: string, name: string, time: string) => {
    clock = at(time);
    await attempt(() => service.update(id, { name }, by));
  });

  when(/^"(.*)" describes "(.*)" as "(.*)" at (\S+)$/, async (by: string, id: string, description: string, time: string) => {
    clock = at(time);
    await attempt(() => service.update(id, { description }, by));
  });

  when(/^"(.*)" renames "(.*)" to "(.*)" based on version (\d+)$/, async (by: string, id: string, name: string, version: string) => {
    await attempt(() => service.update(id, { name, expectedVersion: Number(version) }, by));
  });

  then(/^the conflict "(.*)" should be raised(?: with the version (\d+))?$/, (code: string, version: string | undefined) => {
    expect(raised).toBeInstanceOf(AppError);
    expect((raised as AppError).code).toBe(code);
    expect((raised as AppError).status).toBe(409);
    if (version !== undefined) expect((raised as AppError).details).toEqual({ version: Number(version) });
  });

  and(/^the manifest "(.*)" should be named "(.*)" at version (\d+)$/, async (id: string, name: string, version: string) => {
    expect(await service.get(id)).toMatchObject({ name, version: Number(version) });
  });

  given(/^the groups "(.*)" list "(.*)"$/, (codes: string, id: string) => {
    groupsOf.set(
      id,
      list(codes).map((code) => ({ id: `id-${code}`, code, name: `Group ${code}` })),
    );
  });

  then(/^the refusal should name the groups "(.*)"$/, (codes: string) => {
    expect(raised).toMatchObject({ status: 409, code: 'MANIFEST_IN_GROUPS' });
    expect((raised as AppError).details).toEqual({ groups: list(codes).map((code) => ({ id: `id-${code}`, code, name: `Group ${code}` })) });
    for (const code of list(codes)) expect((raised as AppError).message).toContain(`"${code}"`);
    // What the editor does next, a closed group included (george's decision of 30 Dec 2026).
    expect((raised as AppError).message).toContain('Take it away there first; if a group is closed, reopen it, take the manifest away and close it again');
  });

  when(/^"(.*)" is deleted(?: based on version (\d+))?$/, async (id: string, version: string | undefined) => {
    await attempt(() => service.remove(id, version === undefined ? undefined : Number(version)));
  });

  and(/^deleting "(.*)" should raise a NotFoundError$/, async (id: string) => {
    expectErrorNamed(await captureError(() => service.remove(id, undefined)), 'NotFoundError');
  });

  then(/^the list should be "(.*)"$/, async (idsText: string) => {
    expect((await service.list({})).map((row) => row.id)).toEqual(list(idsText));
  });

  and(/^the list of the purpose "(.*)" should be "(.*)"$/, async (purpose: string, idsText: string) => {
    expect((await service.list({ purpose: purpose as GameManifestPurpose })).map((row) => row.id)).toEqual(list(idsText));
  });

  and(/^the list of the language "(.*)" should be "(.*)"$/, async (code: string, idsText: string) => {
    expect((await service.list({ langCode: code })).map((row) => row.id)).toEqual(list(idsText));
  });

  and(
    /^the summary "(.*)" in the list should count (\d+) games, (\d+) visible and (\d+) with problems$/,
    async (id: string, count: string, visible: string, problems: string) => {
      const row: GameManifestSummary | undefined = (await service.list({})).find((summary) => summary.id === id);
      expect(row).toMatchObject({ entryCount: Number(count), visibleCount: Number(visible), problemCount: Number(problems) });
    },
  );

  and(/^reading the language manifest of "(.*)" should give "(.*)" with the games "(.*)"$/, async (code: string, id: string, keys: string) => {
    const read = await service.getLanguage(code);
    expect({ id: read.id, games: read.entries.map((entry) => entry.appKey) }).toEqual({ id, games: list(keys) });
  });

  and(/^reading "(.*)" should give "(.*)" with the games "(.*)"$/, async (target: string, id: string, keys: string) => {
    const read = await service.get(target);
    expect({ id: read.id, games: read.entries.map((entry) => entry.appKey) }).toEqual({ id, games: list(keys) });
  });

  and(/^reading "(.*)" should raise a NotFoundError$/, async (id: string) => {
    expectErrorNamed(await captureError(() => service.get(id)), 'NotFoundError');
  });

  and(/^reading the language manifest of "(.*)" should raise a NotFoundError$/, async (code: string) => {
    expectErrorNamed(await captureError(() => service.getLanguage(code)), 'NotFoundError');
  });

  // T006: games of a manifest.
  const game = (key: string): GameManifestEntry => {
    const found = answer?.entries.find((entry) => entry.appKey === key);
    if (!found) throw new Error(`No game "${key}" in the answer`);
    return found;
  };
  const expectCode = (error: unknown, code: string): void => {
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe(code);
  };

  given(/^the pack "(.*)" of "(.*)" in "(.*)" v(\d+) is not ready$/, (kind: string, key: string, code: string, version: string) => {
    const [engine = '', book = ''] = key.split(':');
    const id = packId(kind, engine, book, kind === 'lang' ? code : '', version);
    packs = packs.map((item) => (item.id === id ? { ...item, packBytes: null } : item));
  });

  given(/^the packs of "(.*)" in "(.*)" are (a language pack only|a book and a language pack that is not ready)$/, (key: string, code: string, which: string) => {
    const [engine = '', book = ''] = key.split(':');
    packs.push(packRecord({ kind: 'lang', engine, book, lang: code, version: '1', ready: which === 'a language pack only' ? 'yes' : 'no' }));
    if (which !== 'a language pack only') packs.push(packRecord({ kind: 'core', engine, book, version: '1' }));
  });

  given(/^the manifest "(.*)" holds (\d+) games$/, async (id: string, count: string) => {
    await repository.write(id, (current) =>
      Promise.resolve({
        manifest: current.manifest,
        entries: Array.from({ length: Number(count) }, (_, index) => entryOf(id, 'sw', { appKey: `game-${String(index)}` }, index)),
      }),
    );
  });

  when(/^"(.*)" adds "(.*)" to "(.*)" at (\S+)$/, async (by: string, key: string, id: string, time: string) => {
    clock = at(time);
    await attempt(() => service.addEntry(id, key, undefined, by));
    expect(raised).toBeUndefined();
  });

  then(/^the answer should list the games "(.*)" at version (\d+)$/, (keys: string, version: string) => {
    expect(raised).toBeUndefined();
    expect({ games: answer?.entries.map((entry) => entry.appKey), positions: answer?.entries.map((entry) => entry.position), version: answer?.version }).toEqual({
      games: list(keys),
      positions: list(keys).map((_, index) => index + 1),
      version: Number(version),
    });
  });

  and(/^the game "(.*)" should pin "(.*)", on, by "(.*)" at (\S+)$/, async (key: string, pins: string, by: string, time: string) => {
    expect(game(key).packs.map((pack) => pack.pinned?.id)).toEqual(list(pins));
    expect(game(key)).toMatchObject({ enabled: true, visible: true });
    const [entry] = (await repository.findEntries([answer?.id ?? ''])).filter((row) => row.appKey === key);
    expect(entry).toMatchObject({ updatedBy: by, updatedAt: at(time) });
  });

  and(/^the available games of the answer should be "(.*)"$/, (keys: string) => {
    expect(answer?.available.map((item) => item.appKey)).toEqual(list(keys));
  });

  then(/^adding "(.*)" to "(.*)" should raise the (?:refusal|conflict) "(.*)"$/, async (key: string, id: string, code: string) => {
    expectCode(await captureError(() => service.addEntry(id, key, undefined, 'e@x.org')), code);
  });

  when(/^"(.*)" switches "(.*)" in "(.*)" (on|off) at (\S+)$/, async (by: string, key: string, id: string, state: string, time: string) => {
    clock = at(time);
    await attempt(() => service.changeEntry(id, key, { enabled: state === 'on' }, undefined, by));
  });

  when(/^"(.*)" retitles "(.*)" in "(.*)" "(.*)" at (\S+)$/, async (by: string, key: string, id: string, title: string, time: string) => {
    clock = at(time);
    await attempt(() => service.changeEntry(id, key, { title }, undefined, by));
  });

  and(/^the game "(.*)" of the answer should be off and not visible$/, (key: string) => {
    expect(game(key)).toMatchObject({ enabled: false, visible: false });
  });

  and(/^the game "(.*)" of the answer should be titled "(.*)", (not )?the default$/, (key: string, title: string, not: string | undefined) => {
    expect(game(key)).toMatchObject({ title, isDefaultTitle: not === undefined });
  });

  and(/^the game "(.*)" of the answer should be at position (\d+)$/, (key: string, position: string) => {
    expect(game(key).position).toBe(Number(position));
  });

  and(/^changing "(.*)" in "(.*)" should raise a NotFoundError$/, async (key: string, id: string) => {
    expectErrorNamed(await captureError(() => service.changeEntry(id, key, { enabled: false }, undefined, 'e@x.org')), 'NotFoundError');
  });

  when(/^"(.*)" removes "(.*)" from "(.*)" at (\S+)$/, async (by: string, key: string, id: string, time: string) => {
    clock = at(time);
    await attempt(() => service.removeEntry(id, key, undefined, by));
  });

  and(/^removing "(.*)" from "(.*)" should raise a NotFoundError$/, async (key: string, id: string) => {
    expectErrorNamed(await captureError(() => service.removeEntry(id, key, undefined, 'e@x.org')), 'NotFoundError');
  });

  then(/^removing "(.*)" from "(.*)" based on version (\d+) should raise the conflict "(.*)"$/, async (key: string, id: string, version: string, code: string) => {
    expectCode(await captureError(() => service.removeEntry(id, key, Number(version), 'e@x.org')), code);
  });

  when(/^"(.*)" orders "(.*)" as "(.*)" at (\S+)$/, async (by: string, id: string, keys: string, time: string) => {
    clock = at(time);
    await attempt(() => service.order(id, list(keys), undefined, by));
  });

  then(/^ordering "(.*)" as "(.*)" should raise a BadRequestError$/, async (id: string, keys: string) => {
    expectErrorNamed(await captureError(() => service.order(id, list(keys), undefined, 'e@x.org')), 'BadRequestError');
  });

  // T007: moving a pin.
  when(/^"(.*)" pins the "(.*)" of "(.*)" in "(.*)" to "(.*)" at (\S+)$/, async (by: string, kind: string, key: string, id: string, item: string, time: string) => {
    clock = at(time);
    await attempt(() => service.pin(id, key, kind as GameManifestPackKind, item, undefined, by));
    expect(raised).toBeUndefined();
  });

  and(/^the part "(.*)" of "(.*)" in the answer should pin "(.*)", (newer available|not newer)$/, (kind: string, key: string, item: string, newer: string) => {
    expect(game(key).packs.find((pack) => pack.kind === kind)).toMatchObject({ pinned: { id: item }, newerAvailable: newer === 'newer available' });
  });

  and(/^the part "(.*)" of "(.*)" in "(.*)" should pin "(.*)"$/, async (kind: string, key: string, id: string, item: string) => {
    const read = await service.get(id);
    expect(read.entries.find((entry) => entry.appKey === key)?.packs.find((pack) => pack.kind === kind)?.pinned?.id).toBe(item);
  });

  then(/^pinning the "(.*)" of "(.*)" in "(.*)" to "(.*)" should raise the refusal "(.*)"$/, async (kind: string, key: string, id: string, item: string, code: string) => {
    expectCode(await captureError(() => service.pin(id, key, kind as GameManifestPackKind, item, undefined, 'e@x.org')), code);
  });

  then(/^pinning the "(.*)" of "(.*)" in "(.*)" to "(.*)" should raise an? (\w+)$/, async (kind: string, key: string, id: string, item: string, name: string) => {
    expectErrorNamed(await captureError(() => service.pin(id, key, kind as GameManifestPackKind, item, undefined, 'e@x.org')), name);
  });

  // #122: the state as stored.
  then(/^the stored manifest "(.*)" should be in the state "(.*)"$/, async (id: string, state: string) => {
    expect((await repository.findById(id))?.state).toBe(state);
  });

  // T047: a language that lost its language manifest gets it back when it is read.
  when(/^the language manifest of "(.*)" is read$/, async (code: string) => {
    answer = await service.getLanguage(code);
  });

  // T009: a new language's manifest.
  when(/^the language manifest of "(.*)" is made$/, async (code: string) => {
    await service.createLanguageManifest(code);
  });

  then(/^the language manifest of "(.*)" should be "(.*)", empty, named "(.*)" at version (\d+) by "(.*)"$/, async (code: string, id: string, name: string, version: string, by: string) => {
    const read = await service.getLanguage(code);
    expect(read).toMatchObject({ id, purpose: 'language', name, version: Number(version), createdBy: by, updatedBy: by, entries: [] });
  });

  // T013: the asset checks.
  given(/^the asset check answers "(.*)" for "(.*)" and fails for "(.*)"$/, (status: string, key: string, _failing: string) => {
    checks = new Map([[key, status as GameManifestCheck['status']]]);
    checkCalls = [];
    broken = undefined;
  });

  given(/^the asset check itself breaks with "(.*)"$/, (message: string) => {
    checkCalls = [];
    broken = message;
  });

  when(/^"(.*)" is read( with the checks)?$/, async (id: string, withChecks: string | undefined) => {
    await attempt(() => service.get(id, { checks: withChecks !== undefined }));
  });

  when(/^"(.*)" is read with the checks of the first (\d+) games?$/, async (id: string, limit: string) => {
    await attempt(() => service.get(id, { checks: true, checkLimit: Number(limit) }));
  });

  then(/^the asset check should have been asked once, for "(.*)" in "(.*)"$/, (keys: string, langCode: string) => {
    expect(checkCalls).toEqual([`${keys} in ${langCode}`]);
  });

  then(/^the game "(.*)" of the answer should have no check$/, (key: string) => {
    expect('check' in game(key)).toBe(false);
  });

  then(/^the game "(.*)" of the answer should have the check "(.*)" with (?:no message|the message "(.*)")$/, (key: string, status: string, message: string | undefined) => {
    expect(game(key).check).toEqual({ status, message: message ?? null });
  });

  then('no game of the answer should have a check', () => {
    expect(answer?.entries.some((entry) => 'check' in entry)).toBe(false);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'game-manifests.service.feature'))], [steps]);
