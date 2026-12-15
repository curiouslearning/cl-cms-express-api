import { randomUUID } from 'node:crypto';
import type { StepDefinitions } from 'jest-cucumber';
import type { Repositories } from '../repositories';

const FTM_APP_ID = '40000000-0000-4000-8000-000000000001';
const SEEDED_CONTENT_ID = '50000000-0000-4000-8000-000000000001';
const AT = new Date('2026-11-06T00:00:00.000Z');

type Kind = 'word' | 'grapheme' | 'sound';
interface NewReference {
  path: string;
  refType: string;
  targetId: string;
  fingerprint: string;
}

/** The atomic delete guard and the reference-locking save (reference-guard.repository.feature), for any data source. */
export const referenceGuardContract =
  (factory: () => Promise<Repositories>): StepDefinitions =>
  ({ given, when, then }) => {
    let repos: Repositories;
    let outcome: unknown;
    let saved: unknown;
    let rounds: { deleted: unknown; saved: unknown }[] = [];
    let current: { kind: Kind; id: string } | undefined;
    let version = 0;
    /** The word "cat" the background creates (the base seed has no words). */
    let catId = '';
    const newWord = (text: string) => ({
      id: randomUUID(), languageCode: 'en', text, gloss: null, tags: null, audioKey: null, audioType: null, audioFingerprint: null, audioBytes: null, createdAt: AT, updatedAt: AT,
    });

    const idOf = async (kind: Kind, name: string): Promise<string> => {
      if (kind === 'word') {
        if (name === 'cat') return catId;
      } else {
        const g = await repos.phonics.findGraphemeByText('en', name);
        if (!g) throw new Error(`No grapheme ${name}`);
        if (kind === 'grapheme') return g.id;
        const [sound] = await repos.phonics.listSounds([g.id]);
        if (!sound) throw new Error(`No sound of ${name}`);
        return sound.id;
      }
      throw new Error(`No ${kind} ${name}`);
    };
    const saveVersion = async (references: NewReference[]): Promise<unknown> => {
      const [schema] = await repos.apps.listSchemaVersions(FTM_APP_ID);
      if (!schema) throw new Error('The seeded app has no schema version');
      version += 1;
      return repos.apps.insertContentVersion(
        SEEDED_CONTENT_ID,
        {
          id: randomUUID(),
          contentId: SEEDED_CONTENT_ID,
          appId: FTM_APP_ID,
          schemaId: schema.id,
          schemaVersion: schema.schemaVersion,
          data: { title: `v${String(version)}` },
          resolved: null,
          hasReferences: references.length > 0,
          source: 'editor',
          basedOnVersionId: null,
          createdAt: new Date(AT.getTime() + version * 1000),
          createdBy: 'editor@curiouslearning.org',
        },
        references,
        { updatedAt: new Date(AT.getTime() + version * 1000), updatedBy: 'editor@curiouslearning.org' },
      );
    };
    const reference = (kind: Kind, id: string): NewReference => ({ path: '/ref', refType: kind, targetId: id, fingerprint: 'fp' });

    given('the repositories of the data source, freshly seeded', async () => {
      repos = await factory();
      outcome = undefined;
      saved = undefined;
      rounds = [];
      version = 0;
      current = undefined;
      const cat = await repos.phonics.insertWord(newWord('cat'), []);
      if (typeof cat !== 'object') throw new Error(`Cannot create the word: ${cat}`);
      catId = cat.id;
    });

    given(/^a content version references the (word|grapheme|sound) "(.*)"$/, async (kind: string, name: string) => {
      current = { kind: kind as Kind, id: await idOf(kind as Kind, name) };
      expect(typeof (await saveVersion([reference(current.kind, current.id)]))).toBe('object');
    });

    given('a newer content version references nothing', async () => {
      expect(typeof (await saveVersion([]))).toBe('object');
    });

    given(/^the word "(.*)" is deleted$/, async (name: string) => {
      const id = await idOf('word', name);
      expect(typeof (await repos.phonics.deleteWord(id))).toBe('object');
    });

    when(/^I delete the (word|grapheme|sound) "(.*)"$/, async (kind: string, name: string) => {
      current = { kind: kind as Kind, id: await idOf(kind as Kind, name) };
      if (kind === 'word') outcome = await repos.phonics.deleteWord(current.id);
      else if (kind === 'grapheme') outcome = await repos.phonics.deleteGrapheme(current.id);
      else outcome = await repos.phonics.deleteSound(current.id);
    });

    when(/^I save a content version that references the word "(.*)"$/, async (name: string) => {
      current = { kind: 'word', id: await idOf('word', name) };
      saved = await saveVersion([reference('word', current.id)]);
    });

    when(/^the word "(.*)" is deleted while a content version references it, (\d+) times$/, async (name: string, times: string) => {
      for (let i = 0; i < Number(times); i += 1) {
        let id = (await repos.phonics.findWordByText('en', name))?.id;
        if (!id) {
          const created = await repos.phonics.insertWord(newWord(name), []);
          if (typeof created !== 'object') throw new Error(`Cannot recreate the word: ${created}`);
          id = created.id;
        }
        const wordId = id;
        const [deleted, stored] = await Promise.all([repos.phonics.deleteWord(wordId), saveVersion([reference('word', wordId)])]);
        rounds.push({ deleted, saved: stored });
        // Leave the word and the references in a clean state for the next round.
        await saveVersion([]);
      }
    });

    then(/^the delete should report (\d+) referencing contents?$/, (n: string) => {
      expect(outcome).toEqual({ referenced: Number(n) });
    });

    then('the delete should succeed', () => {
      expect(outcome).toBeDefined();
      expect(typeof outcome === 'object' && outcome !== null && 'referenced' in outcome).toBe(false);
      expect(outcome).not.toBe('not-found');
    });

    then(/^the (word|grapheme|sound) "(.*)" should still exist$/, async (kind: string, name: string) => {
      const id = await idOf(kind as Kind, name);
      const row =
        kind === 'word' ? await repos.phonics.findWord(id) : kind === 'grapheme' ? await repos.phonics.findGrapheme(id) : await repos.phonics.findSound(id);
      expect(row).toBeDefined();
    });

    /** The asset whose registry row is checked: the grapheme of a sound. */
    const registryId = async (): Promise<string> => {
      if (!current) throw new Error('No asset');
      if (current.kind === 'sound') {
        const sound = await repos.phonics.findSound(current.id);
        return sound?.graphemeId ?? '';
      }
      return current.id;
    };

    then('its registry row should be live', async () => {
      const row = await repos.library.findAsset(await registryId());
      expect(row).toBeDefined();
      expect(row?.retiredAt).toBeNull();
    });

    then('its registry row should be retired', async () => {
      const row = await repos.library.findAsset(await registryId());
      expect(row?.retiredAt).not.toBeNull();
    });

    then('the save should be refused as references gone', () => {
      expect(saved).toEqual({ referencesGone: [{ path: '/ref', refType: 'word', targetId: catId }] });
    });

    then('the content should have no content version for the reference', async () => {
      expect((await repos.apps.listContentVersions(SEEDED_CONTENT_ID)).length).toBe(1);
      expect(await repos.apps.countReferences([{ type: 'word', id: catId }])).toBe(0);
    });

    then('in every round either the delete was refused and the save stored, or the delete succeeded and the save was refused', () => {
      expect(rounds).toHaveLength(25);
      for (const { deleted, saved: stored } of rounds) {
        const refused = typeof deleted === 'object' && deleted !== null && 'referenced' in deleted;
        const savedOk = typeof stored === 'object' && stored !== null && 'id' in stored;
        const gone = typeof stored === 'object' && stored !== null && 'referencesGone' in stored;
        expect(refused ? savedOk : gone).toBe(true);
      }
    });
  };
