import { randomUUID } from 'node:crypto';
import type { StepDefinitions } from 'jest-cucumber';
import type { UnitOfWork } from '@/shared/data/unit-of-work';
import type { LibraryRepository, SnapshotDraft, SnapshotRecord, SyllableRecord } from '../library.repository';

export interface SnapshotRig {
  repo: LibraryRepository;
  /** The unit of work over the same store. */
  unitOfWork: UnitOfWork;
  /** While true, storing a snapshot's items throws (after the snapshot row is written) to prove the rollback. */
  failItems: { on: boolean };
}

const AT = Date.parse('2026-11-05T00:00:00.000Z');
let tick = 0;
const nextTime = (): Date => new Date(AT + (tick += 1) * 1000);

const base = (languageCode: string, text: string) => ({
  id: randomUUID(),
  languageCode,
  text,
  audioKey: null,
  audioType: null,
  audioFingerprint: null,
  audioBytes: null,
  createdAt: nextTime(),
  updatedAt: nextTime(),
});

/** The contract every snapshot repository must pass (library.snapshots.repository.feature). */
export const snapshotsContract =
  (factory: () => Promise<SnapshotRig>): StepDefinitions =>
  ({ given, when, then }) => {
    let rig: SnapshotRig;
    let result: Awaited<ReturnType<LibraryRepository['snapshots']['create']>> | undefined;
    let pair: Awaited<ReturnType<LibraryRepository['snapshots']['create']>>[] = [];
    let raced: Awaited<ReturnType<LibraryRepository['snapshots']['create']>> | undefined;
    let failed = false;
    let draft: SnapshotDraft | undefined;
    const captured = (): SnapshotDraft => {
      if (!draft) throw new Error('Nothing was captured');
      return draft;
    };

    const syllableNamed = async (text: string): Promise<SyllableRecord> => {
      const found = (await rig.repo.syllables.list('sw')).find((row) => row.text === text);
      if (!found) throw new Error(`No syllable ${text}`);
      return found;
    };
    const created = (): { snapshot: SnapshotRecord; items: Awaited<ReturnType<LibraryRepository['snapshots']['get']>> extends infer G ? (G extends { items: infer I } ? I : never) : never; unchanged: boolean } => {
      if (!result || result === 'no-language') throw new Error(`Expected a snapshot, got ${String(result)}`);
      return result;
    };
    const detail = async (id: string) => {
      const found = await rig.repo.snapshots.get(id);
      if (!found) throw new Error(`No snapshot ${id}`);
      return found;
    };

    given(/^a library repository with snapshots and the library of "([^"]*)":$/, async (language: string, rows: { type: string; text: string }[]) => {
      rig = await factory();
      result = undefined;
      failed = false;
      for (const row of rows) {
        if (row.type === 'syllable') expect(typeof (await rig.repo.syllables.insert(base(language, row.text)))).toBe('object');
        else expect(typeof (await rig.repo.sentences.insert({ ...base(language, row.text), gloss: null }))).toBe('object');
      }
    });

    given('the snapshot items fail to store', () => {
      rig.failItems.on = true;
    });
    given('the snapshot items store again', () => {
      rig.failItems.on = false;
    });

    when(/^I capture the library of "([^"]*)" at "([^"]*)" by "([^"]*)"$/, async (language: string, at: string, by: string) => {
      draft = await rig.repo.snapshots.capture(language, () => new Date(at), by);
    });
    when('I keep what was captured', async () => {
      result = await rig.unitOfWork.run((unit) => rig.repo.snapshots.keep(captured(), unit));
    });
    when('I keep what was captured in a unit that fails afterwards', async () => {
      const unit = rig.unitOfWork.run(async (handle) => {
        expect(await rig.repo.snapshots.keep(captured(), handle)).toMatchObject({ unchanged: false });
        throw new Error('the unit failed');
      });
      await expect(unit).rejects.toThrow('the unit failed');
    });
    when('I keep what was captured in a unit where the first try fails and the second does not', async () => {
      result = await rig.unitOfWork.run(async (handle) => {
        rig.failItems.on = true;
        await expect(rig.repo.snapshots.keep(captured(), handle)).rejects.toThrow('Storing the snapshot items failed');
        rig.failItems.on = false;
        return rig.repo.snapshots.keep(captured(), handle);
      });
    });

    when('I keep what was captured in a unit after a try with one asset twice, which is refused', async () => {
      const once = captured();
      const twice = { ...once, rows: [...once.rows, ...once.rows.slice(0, 1)] };
      result = await rig.unitOfWork.run(async (handle) => {
        await expect(rig.repo.snapshots.keep(twice, handle)).rejects.toThrow();
        return rig.repo.snapshots.keep(once, handle);
      });
    });

    when(/^I create a snapshot of "([^"]*)" at "([^"]*)" by "([^"]*)"$/, async (language: string, at: string, by: string) => {
      result = await rig.repo.snapshots.create(language, () => new Date(at), by);
    });
    when(/^I try to create a snapshot of "([^"]*)" at "([^"]*)" by "([^"]*)"$/, async (language: string, at: string, by: string) => {
      try {
        result = await rig.repo.snapshots.create(language, () => new Date(at), by);
      } catch {
        failed = true;
      }
    });
    when(/^I rename the syllable "([^"]*)" to "([^"]*)"$/, async (text: string, to: string) => {
      expect(typeof (await rig.repo.syllables.update((await syllableNamed(text)).id, { text: to, updatedAt: nextTime() }))).toBe('object');
    });
    when(/^I delete the syllable "([^"]*)"$/, async (text: string) => {
      expect(typeof (await rig.repo.syllables.delete((await syllableNamed(text)).id))).toBe('object');
    });
    when(/^two snapshots of "([^"]*)" are created at the same time$/, async (language: string) => {
      pair = await Promise.all([
        rig.repo.snapshots.create(language, () => new Date('2026-11-06T09:00:00Z'), 'a@example.org'),
        rig.repo.snapshots.create(language, () => new Date('2026-11-06T09:00:00Z'), 'b@example.org'),
      ]);
    });
    when(/^a snapshot of "([^"]*)" is created while a syllable "([^"]*)" is added$/, async (language: string, text: string) => {
      const [snapshot] = await Promise.all([
        rig.repo.snapshots.create(language, () => new Date('2026-11-06T09:00:00Z'), 'a@example.org'),
        rig.repo.syllables.insert(base(language, text)),
      ]);
      raced = snapshot;
    });

    then(/^the snapshot id should be "([^"]*)" and it should be (new|unchanged)$/, (id: string, state: string) => {
      const { snapshot, unchanged } = created();
      expect({ id: snapshot.id, unchanged }).toEqual({ id, unchanged: state === 'unchanged' });
    });
    then(/^the snapshot should hold (\d+) assets, of day "([^"]*)" and number (\d+), created by "([^"]*)"$/, (n: string, day: string, num: string, by: string) => {
      const { snapshot, items } = created();
      expect({ assetCount: snapshot.assetCount, items: items.length, day: snapshot.day, n: snapshot.n, createdBy: snapshot.createdBy }).toEqual({
        assetCount: Number(n),
        items: Number(n),
        day,
        n: Number(num),
        createdBy: by,
      });
      expect(snapshot.digest).toMatch(/^[0-9a-f]{64}$/);
    });
    then(/^the snapshot items should be "([^"]*)"$/, (expected: string) => {
      expect(created().items.map((item) => `${item.assetType} ${item.key}`).join(', ')).toBe(expected);
    });
    then('every snapshot item should match its registry row', async () => {
      for (const item of created().items) {
        const row = await rig.repo.findAsset(item.assetId);
        expect({ key: item.key, text: item.text, content: item.contentFingerprint, audio: item.audioFingerprint }).toEqual({
          key: row?.key,
          text: row?.text,
          content: row?.contentFingerprint,
          audio: row?.audioFingerprint,
        });
      }
    });
    then(/^"([^"]*)" should have (\d+) snapshots?$/, async (language: string, n: string) => {
      expect(await rig.repo.snapshots.count(language)).toBe(Number(n));
    });
    then(/^the snapshot "([^"]*)" should still hold the text "([^"]*)" for the syllable key "([^"]*)"$/, async (id: string, text: string, key: string) => {
      expect((await detail(id)).items.find((item) => item.key === key)?.text).toBe(text);
    });
    then(/^the snapshot "([^"]*)" should hold the text "([^"]*)" for the syllable key "([^"]*)"$/, async (id: string, text: string, key: string) => {
      expect((await detail(id)).items.find((item) => item.key === key)?.text).toBe(text);
    });
    then(/^the snapshot "([^"]*)" should hold (\d+) assets$/, async (id: string, n: string) => {
      expect((await detail(id)).items).toHaveLength(Number(n));
    });
    then(/^the latest snapshot of "([^"]*)" should be "([^"]*)"$/, async (language: string, id: string) => {
      expect((await rig.repo.snapshots.latest(language))?.id).toBe(id);
    });
    then(/^"([^"]*)" should have no latest snapshot$/, async (language: string) => {
      expect(await rig.repo.snapshots.latest(language)).toBeUndefined();
    });
    then(/^the snapshots of "([^"]*)" newest first should be "([^"]*)" with a total of (\d+)$/, async (language: string, ids: string, total: string) => {
      const page = await rig.repo.snapshots.list(language, 50, 0);
      expect({ ids: page.items.map((s) => s.id).join(', '), total: page.total }).toEqual({ ids, total: Number(total) });
    });
    then(/^a page of (\d+) snapshots? from offset (\d+) should be "([^"]*)" with a total of (\d+)$/, async (limit: string, offset: string, ids: string, total: string) => {
      const page = await rig.repo.snapshots.list('sw', Number(limit), Number(offset));
      expect({ ids: page.items.map((s) => s.id).join(', '), total: page.total }).toEqual({ ids, total: Number(total) });
    });
    then(/^the snapshot "([^"]*)" should not exist$/, async (id: string) => {
      expect(await rig.repo.snapshots.get(id)).toBeUndefined();
    });
    then(/^the snapshot should be refused as "([^"]*)"$/, (outcome: string) => {
      expect(result).toBe(outcome);
    });
    then('exactly one should be new and the other unchanged with the same id', () => {
      const [a, b] = pair;
      if (!a || !b || a === 'no-language' || b === 'no-language') throw new Error('Expected two snapshots');
      expect([a.unchanged, b.unchanged].sort()).toEqual([false, true]);
      expect(a.snapshot.id).toBe(b.snapshot.id);
    });
    then('the snapshot either holds the syllable with its registry facts or holds 3 assets', async () => {
      if (!raced || raced === 'no-language') throw new Error('Expected a snapshot');
      if (raced.items.length === 3) return;
      expect(raced.items).toHaveLength(4);
      const item = raced.items.find((i) => i.text === 'bi');
      const row = item ? await rig.repo.findAsset(item.assetId) : undefined;
      expect(item && row && item.contentFingerprint === row.contentFingerprint && item.key === row.key).toBe(true);
    });
    then('the create should have failed', () => {
      expect(failed).toBe(true);
    });
  };
