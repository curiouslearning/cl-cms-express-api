import { randomUUID } from 'node:crypto';
import type { StepDefinitions } from 'jest-cucumber';
import type { Repositories } from '../repositories';

const FTM_APP_ID = '40000000-0000-4000-8000-000000000001';
const SEEDED_CONTENT_ID = '50000000-0000-4000-8000-000000000001';
const AT = new Date('2026-11-06T00:00:00.000Z');

type Kind = 'word' | 'grapheme' | 'sound' | 'syllable' | 'sentence';
/** The kinds a test can delete, recreate and race against a save. */
type Owned = 'word' | 'syllable' | 'sentence';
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
    /** The word "cat", the syllable "ba" and the sentence "the cat sat" the background creates (the base seed has none), by `kind:name`. */
    const owned = new Map<string, string>();
    const newWord = (text: string) => ({
      id: randomUUID(), languageCode: 'en', text, gloss: null, tags: null, audioKey: null, audioType: null, audioFingerprint: null, audioBytes: null, createdAt: AT, updatedAt: AT,
    });
    const newText = (text: string) => ({ id: randomUUID(), languageCode: 'en', text, audioKey: null, audioType: null, audioFingerprint: null, audioBytes: null, createdAt: AT, updatedAt: AT });
    /** Creates the word, syllable or sentence and remembers its id. */
    const create = async (kind: Owned, name: string): Promise<string> => {
      const row =
        kind === 'word'
          ? await repos.phonics.insertWord(newWord(name), [])
          : kind === 'syllable'
            ? await repos.library.syllables.insert(newText(name))
            : await repos.library.sentences.insert({ ...newText(name), gloss: null });
      if (typeof row !== 'object') throw new Error(`Cannot create the ${kind} ${name}: ${row}`);
      owned.set(`${kind}:${name}`, row.id);
      return row.id;
    };
    const remove = (kind: Owned, id: string): Promise<unknown> =>
      kind === 'word' ? repos.phonics.deleteWord(id) : kind === 'syllable' ? repos.library.syllables.delete(id) : repos.library.sentences.delete(id);
    const exists = async (kind: Owned, id: string): Promise<boolean> =>
      (kind === 'word' ? await repos.phonics.findWord(id) : kind === 'syllable' ? await repos.library.syllables.find(id) : await repos.library.sentences.find(id)) !== undefined;

    const idOf = async (kind: Kind, name: string): Promise<string> => {
      if (kind === 'word' || kind === 'syllable' || kind === 'sentence') {
        const id = owned.get(`${kind}:${name}`);
        if (id) return id;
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
      owned.clear();
      await create('word', 'cat');
      await create('syllable', 'ba');
      await create('sentence', 'the cat sat');
    });

    given(/^a content version references the (word|grapheme|sound|syllable|sentence) "(.*)"$/, async (kind: string, name: string) => {
      current = { kind: kind as Kind, id: await idOf(kind as Kind, name) };
      expect(typeof (await saveVersion([reference(current.kind, current.id)]))).toBe('object');
    });

    given('a newer content version references nothing', async () => {
      expect(typeof (await saveVersion([]))).toBe('object');
    });

    given(/^the (word|syllable|sentence) "(.*)" is deleted$/, async (kind: string, name: string) => {
      const id = await idOf(kind as Owned, name);
      expect(typeof (await remove(kind as Owned, id))).toBe('object');
    });

    when(/^I delete the (word|grapheme|sound|syllable|sentence) "(.*)"$/, async (kind: string, name: string) => {
      current = { kind: kind as Kind, id: await idOf(kind as Kind, name) };
      if (kind === 'grapheme') outcome = await repos.phonics.deleteGrapheme(current.id);
      else if (kind === 'sound') outcome = await repos.phonics.deleteSound(current.id);
      else outcome = await remove(kind as Owned, current.id);
    });

    when(/^I save a content version that references the (word|syllable|sentence) "(.*)"$/, async (kind: string, name: string) => {
      current = { kind: kind as Kind, id: await idOf(kind as Kind, name) };
      saved = await saveVersion([reference(current.kind, current.id)]);
    });

    when(/^the (word|syllable|sentence) "(.*)" is deleted while a content version references it, (\d+) times$/, async (k: string, name: string, times: string) => {
      const kind = k as Owned;
      for (let i = 0; i < Number(times); i += 1) {
        const known = await idOf(kind, name);
        const id = (await exists(kind, known)) ? known : await create(kind, name);
        const [deleted, stored] = await Promise.all([remove(kind, id), saveVersion([reference(kind, id)])]);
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

    then(/^the (word|grapheme|sound|syllable|sentence) "(.*)" should still exist$/, async (kind: string, name: string) => {
      const id = await idOf(kind as Kind, name);
      if (kind === 'grapheme') expect(await repos.phonics.findGrapheme(id)).toBeDefined();
      else if (kind === 'sound') expect(await repos.phonics.findSound(id)).toBeDefined();
      else expect(await exists(kind as Owned, id)).toBe(true);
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
      expect(saved).toEqual({ referencesGone: [{ path: '/ref', refType: current?.kind, targetId: current?.id }] });
    });

    then('the content should have no content version for the reference', async () => {
      if (!current) throw new Error('No asset');
      expect((await repos.apps.listContentVersions(SEEDED_CONTENT_ID)).length).toBe(1);
      expect(await repos.apps.countReferences([{ type: current.kind, id: current.id }])).toBe(0);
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
