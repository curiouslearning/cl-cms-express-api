import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { StepDefinitions } from 'jest-cucumber';
import type { LanguageRecord } from '@/features/languages';
import { libraryModule } from '@/features/library';
import { MOCK_USER_IDS } from '@/features/users';
import { NotFoundError } from '@/shared/http/errors';
import { BatchError } from '../unit-of-work';
import type { Repositories } from '../repositories';

/** The language/phonics reference contract (language-references.repository.feature), for any data source. */
export const languageReferencesContract =
  (factory: () => Promise<Repositories>): StepDefinitions =>
  ({ given, when, then }) => {
    let repos: Repositories;
    let rounds: { deleted: unknown; created: unknown; languageLeft: boolean; rowsLeft: number }[] = [];
    const at = new Date('2026-10-20T00:00:00.000Z');

    const language = (code: string): LanguageRecord => ({
      code,
      tagId: 'Zulu',
      displayName: 'Zulu',
      displayNameNative: 'isiZulu',
      languageInEnglishName: 'Zulu',
      description: '',
      createdAt: at,
      status: 'active',
      script: 'Latin',
      direction: 'ltr',
    });
    const grapheme = (languageCode: string, text: string) => ({
      id: randomUUID(),
      languageCode,
      text,
      notes: '',
      imageKey: null,
      imageType: null,
      imageFingerprint: null,
      imageBytes: null,
      createdAt: at,
      updatedAt: at,
    });
    const phoneme = (languageCode: string, label: string) => ({
      id: randomUUID(),
      languageCode,
      label,
      ipa: null,
      createdAt: at,
      updatedAt: at,
    });
    const word = (languageCode: string, text: string) => ({
      id: randomUUID(),
      languageCode,
      text,
      gloss: null,
      tags: null,
      audioKey: null,
      audioType: null,
      audioFingerprint: null,
      audioBytes: null,
      createdAt: at,
      updatedAt: at,
    });

    const FTM_APP_ID = '40000000-0000-4000-8000-000000000001';
    const SEEDED_CONTENT_ID = '50000000-0000-4000-8000-000000000001';
    const appContent = (langCode: string, name: string) => ({
      id: randomUUID(),
      appId: FTM_APP_ID,
      name,
      langCode,
      schemaVersion: '2.0.0',
      data: { title: name },
      createdAt: at,
      updatedAt: at,
      createdBy: 'editor@curiouslearning.org',
      updatedBy: 'editor@curiouslearning.org',
      syncedAt: null,
    });

    let lastDelete: Awaited<ReturnType<Repositories['languages']['deleteByCode']>> = false;

    /** The outcome alone: whether the language was deleted, or is in use. */
    const deleteLanguage = async (code: string): Promise<boolean | 'in-use'> => {
      const deleted = await repos.languages.deleteByCode(code);
      return typeof deleted === 'object' ? true : deleted;
    };

    given('the repositories of the data source, freshly seeded', async () => {
      repos = await factory();
      rounds = [];
    });

    given(/^a language "(.*)" with no content$/, async (code: string) => {
      expect(await repos.languages.insert(language(code))).toBeDefined();
    });

    when(/^the language "(.*)" is deleted$/, async (code: string) => {
      lastDelete = await repos.languages.deleteByCode(code);
      expect(lastDelete).toHaveProperty('reviewerIds');
    });

    // Git Issue #40: a review outlives its asset, not its language.
    let reviewed = '';
    const review = (languageCode: string) =>
      repos.reviews.add({ id: randomUUID(), assetId: reviewed, languageCode, audioVersionId: null, state: 'aiChecked', comment: null, contentFingerprint: null, via: 'session', createdAt: () => at, createdBy: 'editor@curiouslearning.org' });
    when(/^an asset of "(.*)" is reviewed and deleted$/, async (code: string) => {
      const asset = phoneme(code, 'r');
      reviewed = asset.id;
      await repos.phonics.insertPhoneme(asset);
      expect((await review(code)).outcome).toBe('added');
      await repos.phonics.deletePhoneme(asset.id);
    });
    then(/^reviewing an asset of "(.*)" should report "(.*)"$/, async (code: string, outcome: string) => {
      expect((await review(code)).outcome).toBe(outcome);
    });
    then('the reviews should be gone', async () => {
      expect(await repos.reviews.listFor(reviewed, { limit: 1, offset: 0 })).toEqual({ items: [], total: 0 });
    });

    // Git Issue #62: a review assignment goes with its language.
    const assignReview = (languageCode: string) => {
      const assignment = { id: `a-${languageCode}`, kind: 'asset' as const, languageCode, title: 'Words', checklist: 'text' as const, reviewerId: 'u1', dueOn: '2027-01-15', createdAt: at, createdBy: 'editor@curiouslearning.org' };
      return repos.reviewAssignments.insert(assignment, [{ id: `c-${languageCode}`, position: 1, place: 0, assetId: 'w1', assetType: 'word', subject: 'text', soundId: null }]);
    };
    when(/^a review is assigned in "(.*)" and in "(.*)"$/, async (first: string, second: string) => {
      expect([await assignReview(first), await assignReview(second)]).toEqual(['stored', 'stored']);
    });
    then(/^the review assignment in "(.*)" should be gone with its checks, and the one in "(.*)" kept$/, async (gone: string, kept: string) => {
      expect((await repos.reviewAssignments.findAll()).map(({ assignment }) => assignment.languageCode)).toEqual([kept]);
      expect([(await repos.reviewAssignments.checksOf(`a-${gone}`)).length, (await repos.reviewAssignments.checksOf(`a-${kept}`)).length]).toEqual([0, 1]);
    });
    then(/^assigning a review in "(.*)" should report "(.*)"$/, async (code: string, outcome: string) => {
      expect(await assignReview(code)).toBe(outcome);
    });

    when(/^a phoneme is created in "(.*)"$/, async (code: string) => {
      expect(typeof (await repos.phonics.insertPhoneme(phoneme(code, 'ng')))).toBe('object');
    });

    then(/^creating a grapheme in "(.*)" should report "(.*)"$/, async (code: string, outcome: string) => {
      expect(await repos.phonics.insertGrapheme(grapheme(code, 'ng'))).toBe(outcome);
    });

    then(/^creating a phoneme in "(.*)" should report "(.*)"$/, async (code: string, outcome: string) => {
      expect(await repos.phonics.insertPhoneme(phoneme(code, 'ng'))).toBe(outcome);
    });

    then(/^creating a word in "(.*)" should report "(.*)"$/, async (code: string, outcome: string) => {
      expect(await repos.phonics.insertWord(word(code, 'ngoma'), [])).toBe(outcome);
    });

    when(/^an app content is created in "(.*)"$/, async (code: string) => {
      expect(typeof (await repos.apps.insertContent(appContent(code, 'Zulu levels')))).toBe('object');
    });

    then(/^creating an app content in "(.*)" should report "(.*)"$/, async (code: string, outcome: string) => {
      expect(await repos.apps.insertContent(appContent(code, 'Zulu levels'))).toBe(outcome);
    });

    then(/^moving the seeded app content to "(.*)" should report "(.*)"$/, async (code: string, outcome: string) => {
      expect(await repos.apps.updateContent(SEEDED_CONTENT_ID, { langCode: code })).toBe(outcome);
    });

    when(
      /^the language "(.*)" is deleted while an app content is created in it, (\d+) times$/,
      async (code: string, times: string) => {
        for (let i = 0; i < Number(times); i += 1) {
          if (!(await repos.languages.findByCode(code))) await repos.languages.insert(language(code));
          const [deleted, created] = await Promise.all([
            deleteLanguage(code),
            repos.apps.insertContent(appContent(code, `Round ${String(i)}`)),
          ]);
          rounds.push({
            deleted,
            created,
            languageLeft: (await repos.languages.findByCode(code)) !== undefined,
            rowsLeft: await repos.apps.countByLanguage(code),
          });
          if (typeof created === 'object' && 'id' in created) await repos.apps.deleteContent(created.id);
        }
      },
    );

    /** A recording kept inside a unit, as an upload's is; 'no-language' when the language is gone. */
    const keepRecording = async (languageCode: string): Promise<object | string> => {
      const wordId = randomUUID();
      const id = randomUUID();
      const version = { id, assetId: wordId, assetType: 'word', soundId: null, slot: `${wordId}:audio`, languageCode, objectKey: `words/${wordId}/audio/${id}.mp3` };
      const file = { contentType: 'audio/mpeg', fingerprint: id, bytes: 1, note: null, uploadedAt: null, uploadedBy: null, createdAt: at };
      try {
        return await repos.unitOfWork.run((unit) => repos.audioVersions.record({ ...version, ...file }, unit));
      } catch (error: unknown) {
        if (error instanceof BatchError) return error.reason;
        throw error;
      }
    };
    when(/^a recording is kept in "(.*)"$/, async (code: string) => {
      expect(typeof (await keepRecording(code))).toBe('object');
    });
    then(/^keeping a recording in "(.*)" should be refused as "(.*)"$/, async (code: string, outcome: string) => {
      expect(await keepRecording(code)).toBe(outcome);
    });
    when(/^what a letter's audio is made of is kept in "(.*)"$/, async (languageCode: string) => {
      await repos.unitOfWork.run((unit) => repos.registryWriter.keepSoundAudio(unit, { id: randomUUID(), languageCode, audioFingerprint: 'made of one', soundAudio: [{ soundId: 's1', fingerprint: 'one' }] }));
    });
    when(/^a language is deleted while a recording is kept in it, (\d+) times$/, async (times: string) => {
      for (let i = 0; i < Number(times); i += 1) {
        // A language of its own each time: one with a recording cannot be deleted again.
        const code = `race-${String(i)}`;
        await repos.languages.insert(language(code));
        // A reviewer is given it at the same time: that write locks the language, then the allowlist, as the delete does.
        const email = `race${String(i)}@example.org`;
        const [deleted, created] = await Promise.all([deleteLanguage(code), keepRecording(code), repos.users.insert(reviewer(email, [code]))]);
        if (deleted === true) expect((await repos.users.findByEmail(email))?.reviewLanguages ?? []).toEqual([]);
        rounds.push({ deleted, created, languageLeft: (await repos.languages.findByCode(code)) !== undefined, rowsLeft: await repos.audioVersions.countByLanguage(code) });
      }
    });

    /** The library as src/app.ts wires it, for a syllable's upload and delete. */
    const syllableMedia = (onStored: () => void) => {
      const phonicsTarget = { servedKey: () => Promise.resolve(undefined), servedAudio: () => Promise.resolve([]), write: () => Promise.reject(new Error('not a phonics asset')) };
      return libraryModule({
        repository: repos.library,
        languageExists: async (code) => (await repos.languages.findByCode(code)) !== undefined,
        objects: {
          ...repos.objects,
          putFile: async (...args) => {
            const put = await repos.objects.putFile(...args);
            onStored();
            return put;
          },
        },
        references: { usages: () => Promise.resolve([]), targetApps: () => Promise.resolve([]), appExists: () => Promise.resolve(false) },
        sources: [],
        unitOfWork: repos.unitOfWork,
        registryWriter: repos.registryWriter,
        listLanguages: () => Promise.resolve([]),
        mediaDrafts: repos.mediaDrafts,
        audioVersions: repos.audioVersions,
        reviews: repos.reviews,
        draftTargets: { grapheme: phonicsTarget, word: phonicsTarget },
      }).services.syllableMedia;
    };
    when(/^a language is deleted while a recording is uploaded to its syllable, (\d+) times$/, async (times: string) => {
      let stored: () => void = () => undefined;
      const media = syllableMedia(() => {
        stored();
      });
      const dir = mkdtempSync(join(tmpdir(), 'upload-race-'));
      const bytes = Buffer.from('ID3 a recording');
      const path = join(dir, 'recording');
      writeFileSync(path, bytes);
      const file = { field: 'file', path, size: bytes.length, originalName: 'recording.mp3', mimeType: 'audio/mpeg', head: new Uint8Array(bytes) };
      const by = { email: 'editor@curiouslearning.org', credential: 'session' as const };
      try {
        for (let i = 0; i < Number(times); i += 1) {
          const code = `upload-race-${String(i)}`;
          const id = randomUUID();
          await repos.languages.insert(language(code));
          await repos.library.syllables.insert({ id, languageCode: code, text: 'ba', audioKey: null, audioType: null, audioFingerprint: null, audioBytes: null, createdAt: at, updatedAt: at });
          // Even rounds start the delete when the file is stored, as the upload's unit begins. The syllable is still there,
          // so the delete is refused whatever the upload locks: they prove that the two finish without a deadlock, not that
          // the upload holds the language. Odd rounds start at once and delete the syllable first, so the language can go;
          // the upload is then mostly refused for its missing syllable, before it reaches the language. That a recording
          // holds its language is proved by the round above, which records one with no item under it.
          const storing = new Promise<void>((resolve) => {
            stored = resolve;
          });
          const remove = async (): Promise<boolean | 'in-use'> => {
            if (i % 2 === 0) await storing;
            else await media.deleteAsset(id, by);
            return deleteLanguage(code);
          };
          const upload = media.putAudio(id, file, by).catch((error: unknown) => {
            if (error instanceof NotFoundError) return 'no-language';
            throw error;
          });
          const [deleted, created] = await Promise.all([remove(), upload]);
          const rowsLeft = await repos.audioVersions.countByLanguage(code);
          if (i % 2 === 0) expect([deleted, rowsLeft]).toEqual(['in-use', 1]);
          rounds.push({ deleted, created, languageLeft: (await repos.languages.findByCode(code)) !== undefined, rowsLeft });
        }
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    then(/^"(.*)" should count (\d+) phonics items$/, async (code: string, n: string) => {
      expect(await repos.phonics.countByLanguage(code)).toBe(Number(n));
    });

    then(/^deleting the language "(.*)" should report "(.*)"$/, async (code: string, outcome: string) => {
      expect(String(await deleteLanguage(code))).toBe(outcome);
    });

    then(/^the language "(.*)" should have (\d+) app overrides?$/, async (code: string, n: string) => {
      expect(await repos.languageAppOverrides.findByLanguages([code])).toHaveLength(Number(n));
    });

    then(/^the language "(.*)" should still exist$/, async (code: string) => {
      expect(await repos.languages.findByCode(code)).toBeDefined();
    });

    when(
      /^the language "(.*)" is deleted while a grapheme or a phoneme is created in it, (\d+) times$/,
      async (code: string, times: string) => {
        for (let i = 0; i < Number(times); i += 1) {
          if (!(await repos.languages.findByCode(code))) await repos.languages.insert(language(code));
          const create =
            i % 2 === 0
              ? repos.phonics.insertGrapheme(grapheme(code, `g${String(i)}`))
              : repos.phonics.insertPhoneme(phoneme(code, `p${String(i)}`));
          const [deleted, created] = await Promise.all([deleteLanguage(code), create]);
          rounds.push({
            deleted,
            created,
            languageLeft: (await repos.languages.findByCode(code)) !== undefined,
            rowsLeft: await repos.phonics.countByLanguage(code),
          });
          // Clean up so the next round starts from a language with nothing referring to it.
          for (const g of await repos.phonics.listGraphemes(code)) await repos.phonics.deleteGrapheme(g.id);
          for (const p of await repos.phonics.listPhonemes(code)) await repos.phonics.deletePhoneme(p.id);
        }
      },
    );

    const reviewer = (email: string, reviewLanguages: string[]) => ({
      id: randomUUID(),
      email,
      role: 'asset-reviewer' as const,
      note: null,
      addedBy: null,
      autoAddManifest: null,
      reviewLanguages,
      createdAt: at,
      deactivatedAt: null,
      deactivatedBy: null,
    });
    const EDITOR = 'editor@curiouslearning.org';
    /** The three writes that give a reviewer languages, each on a user of its own. */
    const reviewerWrites = (codes: string[], round: string) => {
      const { id, email, deactivatedAt, deactivatedBy, ...entry } = reviewer(`new${round}@example.org`, codes);
      return [
        { email, write: () => repos.users.insert({ id, email, deactivatedAt, deactivatedBy, ...entry }) },
        { email: EDITOR, write: () => repos.users.update(EDITOR, { role: 'asset-reviewer', reviewLanguages: codes }) },
        { email: 'removed@example.org', write: () => repos.users.reactivate('removed@example.org', entry) },
      ];
    };
    const removeUser = (email: string) => repos.users.deactivate(email, { at, by: MOCK_USER_IDS.admin });

    given(/^a reviewer of "(.*)"$/, async (codes: string) => {
      expect(await repos.users.insert(reviewer('covers@example.org', codes.split(', ')))).toMatchObject({ email: 'covers@example.org' });
    });
    then(/^the reviewer should cover "(.*)"$/, async (codes: string) => {
      expect((await repos.users.findByEmail('covers@example.org'))?.reviewLanguages).toEqual(codes.split(', '));
    });

    then('it should have been taken from the reviewer', async () => {
      expect(lastDelete).toEqual({ reviewerIds: [(await repos.users.findByEmail('covers@example.org'))?.id], groupIds: [] });
    });

    given(/^a group that lists a manifest of "(.*)"$/, async (langCode: string) => {
      const at = new Date('2026-12-30T10:00:00.000Z');
      const by = 'editor@curiouslearning.org';
      const made = { version: 1, description: '', createdAt: at, createdBy: by, updatedAt: at, updatedBy: by };
      await repos.gameManifests.insert({ manifest: { id: 'm-1', purpose: 'pilot', state: 'development', langCode, name: 'Pilot', ...made }, entries: [] });
      await repos.groups.insert({ id: 'g-1', code: 'pilot-north', name: 'North', status: 'open', ...made });
      await repos.groups.write('g-1', ({ group }) => ({ group, manifests: [{ groupId: 'g-1', langCode, manifestId: 'm-1', givenAt: at, givenBy: by }] }));
    });

    then('it should have been taken from the group', async () => {
      expect(lastDelete).toEqual({ reviewerIds: [], groupIds: ['g-1'] });
      expect((await repos.groups.findById('g-1'))?.manifests).toEqual([]);
    });

    given('a removed reviewer', async () => {
      await repos.users.insert(reviewer('removed@example.org', []));
      await removeUser('removed@example.org');
    });

    then(/^adding, changing and re-adding a reviewer of "(.*)" should each report "(.*)"$/, async (codes: string, outcome: string) => {
      for (const { write } of reviewerWrites(codes.split(', '), '')) expect(await write()).toBe(outcome);
      expect(await repos.users.findByEmail('new@example.org')).toBeUndefined();
      expect((await repos.users.findByEmail(EDITOR))?.reviewLanguages).toBeNull();
      expect((await repos.users.findByEmail('removed@example.org'))?.deactivatedAt).not.toBeNull();
    });

    let staleReviewers: string[] = [];

    when(/^the language "(.*)" is deleted while reviewers of it are added, changed and re-added, (\d+) times$/, async (code: string, times: string) => {
      staleReviewers = [];
      for (let i = 0; i < Number(times); i += 1) {
        if (!(await repos.languages.findByCode(code))) await repos.languages.insert(language(code));
        const writes = reviewerWrites([code, 'en'], String(i));
        // Each round starts the writes a little later in the delete: before it, in the middle, after it.
        const started = writes.map(async ({ write }) => {
          await new Promise((resolve) => setTimeout(resolve, i));
          return write();
        });
        const [deleted] = await Promise.all([deleteLanguage(code), ...started]);
        expect(deleted).toBe(true);
        for (const { email } of writes) {
          if ((await repos.users.findByEmail(email))?.reviewLanguages?.includes(code)) staleReviewers.push(`${String(i)} ${email}`);
        }
        await removeUser('removed@example.org');
      }
    });

    then('no reviewer should be left with the deleted language', () => {
      expect(staleReviewers).toEqual([]);
    });

    then('no round should have both deleted the language and kept the new row', () => {
      expect(rounds.length).toBeGreaterThan(0);
      for (const round of rounds) {
        const createdRow = typeof round.created === 'object';
        // Exactly one wins: either the delete (and the create reports no-language) or the create (delete in-use).
        expect(round.deleted === true && createdRow).toBe(false);
        expect(round.languageLeft || round.rowsLeft === 0).toBe(true);
        if (round.deleted === true) expect(round.created).toBe('no-language');
        else expect(round.deleted).toBe('in-use');
      }
    });
  };
