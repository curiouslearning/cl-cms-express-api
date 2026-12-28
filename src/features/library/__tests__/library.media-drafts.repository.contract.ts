import type { StepDefinitions } from 'jest-cucumber';
import { BatchError, type UnitOfWork } from '@/shared/data/unit-of-work';
import { mediaDraftSlot, type MediaDraftRecord, type MediaDraftsRepository } from '../library.media-drafts.repository';

export interface MediaDraftsRig {
  repo: MediaDraftsRepository;
  unitOfWork: UnitOfWork;
}

const AT = new Date('2026-12-22T09:00:00.000Z');

/** The contract every media draft repository must pass (library.media-drafts.repository.feature). */
export const mediaDraftsContract =
  (factory: () => Promise<MediaDraftsRig>): StepDefinitions =>
  ({ given, when, then }) => {
    let rig: MediaDraftsRig;
    let superseded: MediaDraftRecord | undefined;
    let deleted: MediaDraftRecord[] = [];
    let refused: unknown;

    const store = async (field: string, id: string, assetType: string, assetId: string, soundId: string | null, by: string, languageCode = 'en', after: () => void = () => undefined): Promise<void> => {
      const result = await rig.unitOfWork.run(async (unit) => {
        const stored = await rig.repo.insert({
        id,
        assetId,
        assetType,
        field,
        soundId,
        slot: mediaDraftSlot(assetId, field, soundId),
        languageCode,
        objectKey: `${assetType}s/${assetId}/drafts/${id}.bin`,
        contentType: field === 'image' ? 'image/png' : 'audio/mpeg',
        fingerprint: `fp-${id}`,
        bytes: 64,
        createdAt: AT,
        createdBy: by,
        note: null,
      }, unit);
        after();
        return stored;
      });
      expect(result.draft).toMatchObject({ id, status: 'pending' });
      superseded = result.superseded;
    };
    const draft = async (id: string): Promise<MediaDraftRecord> => {
      const found = await rig.repo.find(id);
      if (!found) throw new Error(`No draft ${id}`);
      return found;
    };
    const ids = (rows: readonly MediaDraftRecord[]): string => rows.map((row) => row.id).join(', ');

    given('an empty media draft repository', async () => {
      rig = await factory();
      superseded = undefined;
      deleted = [];
      refused = undefined;
    });

    // Bound once each: the scenarios use them as Given and as When.
    given(/^a token's "([^"]*)" draft "([^"]*)" of the word "([^"]*)" is stored by "([^"]*)"$/, (field: string, id: string, word: string, by: string) =>
      store(field, id, 'word', word, null, by),
    );
    given(/^a token's "([^"]*)" draft "([^"]*)" of the word "([^"]*)" in "([^"]*)" is stored by "([^"]*)"$/, (field: string, id: string, word: string, language: string, by: string) =>
      store(field, id, 'word', word, null, by, language),
    );
    given(/^a token's "([^"]*)" draft "([^"]*)" of the sound "([^"]*)" of the grapheme "([^"]*)" is stored by "([^"]*)"$/, (field: string, id: string, sound: string, grapheme: string, by: string) =>
      store(field, id, 'grapheme', grapheme, sound, by),
    );
    given(/^a token's "([^"]*)" draft "([^"]*)" of the grapheme "([^"]*)" is stored by "([^"]*)"$/, (field: string, id: string, grapheme: string, by: string) =>
      store(field, id, 'grapheme', grapheme, null, by),
    );

    when(/^a token's "([^"]*)" draft "([^"]*)" of the word "([^"]*)" is stored by "([^"]*)" in a unit that then fails$/, async (field: string, id: string, word: string, by: string) => {
      const fail = () => {
        throw new Error('a later step of the unit failed');
      };
      await expect(store(field, id, 'word', word, null, by, 'en', fail)).rejects.toThrow('a later step of the unit failed');
    });

    when(/^"([^"]*)" marks the draft "([^"]*)" "(accepted|discarded)" at "([^"]*)" in a unit$/, async (by: string, id: string, status: 'accepted' | 'discarded', at: string) => {
      refused = undefined;
      try {
        await rig.unitOfWork.run((unit) => rig.repo.review(id, { status, by, at: new Date(at) }, unit));
      } catch (error: unknown) {
        refused = error;
      }
    });

    when(/^"([^"]*)" marks the draft "([^"]*)" "(accepted|discarded)" in a unit that then fails$/, async (by: string, id: string, status: 'accepted' | 'discarded') => {
      await expect(
        rig.unitOfWork.run(async (unit) => {
          await rig.repo.review(id, { status, by, at: AT }, unit);
          throw new Error('a later step of the unit failed');
        }),
      ).rejects.toThrow('a later step of the unit failed');
    });

    then('the review should be refused as not pending', () => {
      expect(refused).toBeInstanceOf(BatchError);
      expect((refused as BatchError).reason).toBe('not-found');
    });

    then(/^the draft "([^"]*)" should be "([^"]*)", created by "([^"]*)", not reviewed$/, async (id: string, status: string, by: string) => {
      expect(await draft(id)).toMatchObject({ status, createdBy: by, reviewedBy: null, reviewedAt: null });
    });

    then(/^the draft "([^"]*)" should be "([^"]*)", reviewed by "([^"]*)" at "([^"]*)"$/, async (id: string, status: string, by: string, at: string) => {
      const row = await draft(id);
      expect([row.status, row.reviewedBy, row.reviewedAt?.toISOString()]).toEqual([status, by, at]);
    });

    then(/^the insert should report "([^"]*)" as superseded$/, (id: string) => {
      expect(superseded?.id).toBe(id);
      expect(superseded?.status).toBe('superseded');
    });

    then(/^the pending drafts of "([^"]*)" should be "([^"]*)"$/, async (assets: string, expected: string) => {
      expect(ids(await rig.repo.listPending(assets.split(', ')))).toBe(expected);
    });

    then(/^the accepted draft of the files "([^"]*)" should be "([^"]*)"$/, async (keys: string, expected: string) => {
      const found = await Promise.all(keys.split(', ').map((key) => rig.repo.findAccepted(key)));
      expect(found.map((row) => row?.id ?? '-').join(', ')).toBe(expected);
    });

    then(/^the pending draft counts of "([^"]*)" should be "([^"]*)"$/, async (language: string, expected: string) => {
      const counts = await rig.repo.countPending(language);
      expect([...counts].sort(([a], [b]) => a.localeCompare(b)).map(([id, n]) => `${id}: ${String(n)}`).join(', ')).toBe(expected);
    });

    then(/^"([^"]*)" should have no pending draft$/, async (asset: string) => {
      expect(await rig.repo.listPending([asset])).toEqual([]);
    });

    when(/^the drafts of the sound "([^"]*)" of "([^"]*)" are deleted$/, async (sound: string, asset: string) => {
      deleted = await rig.repo.deleteFor(asset, sound);
    });
    when(/^the drafts of "([^"]*)" are deleted$/, async (asset: string) => {
      deleted = await rig.repo.deleteFor(asset);
    });
    then(/^the deleted drafts should be "([^"]*)"$/, (expected: string) => {
      expect(ids(deleted)).toBe(expected);
    });
  };
