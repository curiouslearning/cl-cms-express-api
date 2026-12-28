import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { captureError, expectErrorNamed } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import { createMockRegistry } from '../library.registry';
import { createSyllablesService, type SyllablesService } from '../library.service';
import { createSnapshotsService, type SnapshotsService } from '../library.snapshots.service';
import type { LibrarySnapshotDetail } from '../library.types';

const steps: StepDefinitions = ({ given, when, then }) => {
  let clock = new Date('2026-11-06T09:00:00Z');
  let syllables: SyllablesService;
  let snapshots: SnapshotsService;
  let snapshot: LibrarySnapshotDetail | undefined;
  let remembered = '';
  let thrown: unknown;
  let ba = '';
  let settled: { languageCode: string; snapshots: number }[] = [];

  given(/^a snapshot service for the language "(.*)" with the syllable "(.*)"$/, async (languageCode: string, text: string) => {
    clock = new Date('2026-11-06T09:00:00Z');
    snapshot = undefined;
    const registry = createMockRegistry({ languageExists: (code) => Promise.resolve(code !== 'zz') });
    const deps = { repository: registry.repository, languageExists: (code: string) => Promise.resolve(code !== 'zz'), now: () => clock };
    syllables = createSyllablesService(deps);
    settled = [];
    const settleAudio = async (code: string): Promise<void> => void settled.push({ languageCode: code, snapshots: (await registry.repository.snapshots.list(code, 1, 0)).total });
    snapshots = createSnapshotsService({ ...deps, settleAudio });
    ba = (await syllables.create({ languageCode, text })).id;
  });

  given(/^the clock reads "(.*)"$/, (iso: string) => {
    clock = new Date(iso);
  });

  when(/^I create a snapshot by "(.*)"$/, async (by: string) => {
    snapshot = (await snapshots.create('pt-BR', by)).snapshot;
  });
  when(/^I try to create a snapshot of "(.*)"$/, async (code: string) => {
    thrown = await captureError(() => snapshots.create(code, 'ed@example.org'));
  });
  when(/^I try to get the snapshot "(.*)"$/, async (id: string) => {
    thrown = await captureError(() => snapshots.get(id, true));
  });
  when(/^I try to get the latest snapshot of "(.*)"$/, async (code: string) => {
    thrown = await captureError(() => snapshots.latest(code, true));
  });
  when('I remember the digest', () => {
    remembered = snapshot?.digest ?? '';
  });
  when(/^I rename the syllable "(.*)" to "(.*)"$/, async (_from: string, to: string) => {
    await syllables.update(ba, { text: to });
  });

  then(/^the snapshot id should be "(.*)"$/, (id: string) => {
    expect(snapshot?.id).toBe(id);
  });
  then(/^the audio of "(.*)" should have been settled once, before the snapshot$/, (languageCode: string) => {
    expect(settled).toEqual([{ languageCode, snapshots: 0 }]);
  });
  then(/^the snapshot day should be "(.*)"$/, (day: string) => {
    expect(snapshot?.day).toBe(day);
  });
  then(/^getting "(.*)" should give the same snapshot$/, async (id: string) => {
    expect(await snapshots.get(id, true)).toEqual(snapshot);
  });
  then(/^the latest snapshot of "(.*)" should be "(.*)"$/, async (code: string, id: string) => {
    expect((await snapshots.latest(code, true)).id).toBe(id);
  });
  then(/^the latest snapshot id of "(.*)" should be (none|"(.*)")$/, async (code: string, expected: string) => {
    expect(await snapshots.latestId(code)).toBe(expected === 'none' ? null : expected.replaceAll('"', ''));
  });
  then(/^the digest should (equal|differ from) the remembered one$/, (how: string) => {
    if (how === 'equal') expect(snapshot?.digest).toBe(remembered);
    else expect(snapshot?.digest).not.toBe(remembered);
  });
  then(/^a "(.*)" should be raised$/, (name: string) => {
    expectErrorNamed(thrown, name);
  });
  then(/^the first listed snapshot should count (\d+) syllables? and (\d+) words$/, async (syllableCount: string, wordCount: string) => {
    const page = await snapshots.list('pt-BR', 50, 0, true);
    expect(page.items[0]?.counts).toMatchObject({ syllable: Number(syllableCount), word: Number(wordCount) });
    expect(page.items[0]).not.toHaveProperty('items');
  });

  then(/^reading the snapshot "(.*)" with the author (hidden|shown) should give (no creator|"(.*)")$/, async (id: string, mode: string, expected: string) => {
    expect((await snapshots.get(id, mode === 'shown')).createdBy).toBe(expected === 'no creator' ? null : expected.replaceAll('"', ''));
  });
  then(/^reading the latest snapshot of "(.*)" with the author hidden should give no creator$/, async (code: string) => {
    expect((await snapshots.latest(code, false)).createdBy).toBeNull();
  });
  then(/^listing the snapshots of "(.*)" with the author hidden should give no creator$/, async (code: string) => {
    expect((await snapshots.list(code, 50, 0, false)).items.map((s) => s.createdBy)).toEqual([null]);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'library.snapshots.service.feature'))], [steps]);
