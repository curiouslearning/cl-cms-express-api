import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { AppError, ValidationIssue } from '@/shared/http/errors';
import { featurePath } from '@test/support/test-app';
import type { LibraryAssetRecord } from '../library.repository';
import type { ReviewsRepository, ReviewState } from '../library.reviews.repository';
import { createMockReviewsRepository } from '../library.reviews.repository.mock';
import { createReviewsService, currentReview, type ReviewsService, type ReviewTarget } from '../library.reviews.service';

const ALL = { limit: 200, offset: 0 };
const NOW = new Date('2026-12-29T10:00:00.000Z');

const steps: StepDefinitions = ({ given, when, then }) => {
  let assets: Map<string, LibraryAssetRecord>;
  let repository: ReviewsRepository;
  let service: ReviewsService;
  let languageGone: boolean;
  let editAfterRead: string | undefined;
  let goneWhenRead: string | undefined;
  let refused: AppError | undefined;

  const asset = (id: string, assetType: string): LibraryAssetRecord => ({
    id, languageCode: 'en', assetType, key: `en.${assetType}.${id}`, text: id, contentFingerprint: 'before', audioFingerprint: null, createdAt: NOW, updatedAt: NOW, retiredAt: null,
  });
  const write = async (who: string, target: ReviewTarget, state?: string, comment?: string, contentMarker?: string): Promise<void> => {
    refused = undefined;
    try {
      await service.add(target, { state: state as ReviewState | undefined, comment, contentMarker }, { email: 'ed@example.org', credential: who === 'token' ? 'bearer' : 'session' });
    } catch (error: unknown) {
      refused = error as AppError;
    }
  };
  const change = (id: string, patch: Partial<LibraryAssetRecord>): void => {
    assets.set(id, { ...(assets.get(id) ?? asset(id, 'word')), ...patch });
  };

  const markerOf = (id: string): string => assets.get(id)?.contentFingerprint ?? '';
  const edit = (id: string): void => {
    editAfterRead = undefined;
    change(id, { contentFingerprint: `${markerOf(id)}+` });
  };

  given(/^the word "(.*)" with the recordings "(.*)" and "(.*)"$/, (word: string, first: string, second: string) => {
    assets = new Map([[word, asset(word, 'word')], ['u1', asset('u1', 'ui_text')]]);
    languageGone = false;
    editAfterRead = undefined;
    goneWhenRead = undefined;
    repository = createMockReviewsRepository({ languageExists: () => Promise.resolve(!languageGone) });
    service = createReviewsService({
      repository,
      findAsset: (id) => Promise.resolve(assets.get(id)),
      contentMarker: (id) => {
        if (goneWhenRead === id) return Promise.resolve(null);
        const marker = markerOf(id);
        if (editAfterRead === id) edit(id);
        return Promise.resolve(marker);
      },
      findAudioVersion: (id) => Promise.resolve([first, second].includes(id) ? { id, assetId: word } : undefined),
      now: () => NOW,
    });
  });

  when(/^a (person|token) sets (?:the UI text )?"([^"]*)" to "([^"]*)"$/, (who: string, assetId: string, state: string) => write(who, { assetId }, state));
  when(/^a (person|token) sets "([^"]*)" to "([^"]*)", having read "([^"]*)"$/, (who: string, assetId: string, state: string, marker: string) => write(who, { assetId }, state, undefined, marker));
  when(/^a (person|token) sets "([^"]*)" to "([^"]*)" with the comment "([^"]*)"$/, (who: string, assetId: string, state: string, comment: string) => write(who, { assetId }, state, comment));
  when(/^a (person|token) sets the recording "([^"]*)" to "([^"]*)"$/, (who: string, audioVersionId: string, state: string) => write(who, { audioVersionId }, state));
  when(/^a (person|token) sets the recording "([^"]*)" to "([^"]*)" with the comment "([^"]*)"$/, (who: string, audioVersionId: string, state: string, comment: string) =>
    write(who, { audioVersionId }, state, comment),
  );
  when(/^a (person|token) comments "([^"]*)" on "([^"]*)"$/, (who: string, comment: string, assetId: string) => write(who, { assetId }, undefined, comment));
  when(/^a person sends neither for "([^"]*)"$/, (assetId: string) => write('person', { assetId }));
  when(/^the content of "([^"]*)" changes$/, edit);
  given(/^"([^"]*)" is deleted when its content is next read$/, (id: string) => {
    goneWhenRead = id;
  });
  given(/^the content of "([^"]*)" changes right after it is next read$/, (id: string) => {
    editAfterRead = id;
  });
  when(/^"([^"]*)" is deleted$/, (id: string) => {
    change(id, { retiredAt: NOW });
  });
  when('the language is deleted', () => {
    languageGone = true;
  });

  then(/^the state of "([^"]*)" should be "([^"]*)", (never set|set now|changed since)$/, async (id: string, state: string, when_: string) => {
    const current = await repository.currentByLanguage('en');
    expect(currentReview(current.get(id), () => assets.get(id)?.contentFingerprint ?? '')).toEqual({
      state,
      reviewedAt: when_ === 'never set' ? null : NOW.toISOString(),
      changedSince: when_ === 'changed since',
    });
  });
  then(/^the state of the recording "([^"]*)" should be "([^"]*)"$/, async (id: string, state: string) => {
    expect((await service.ofRecordings('w1', markerOf('w1'))).get(id)?.state ?? 'notReviewed').toBe(state);
  });
  then(/^the recording "([^"]*)" should (not )?be changed since its review$/, async (id: string, not: string | null) => {
    expect((await service.ofRecordings('w1', markerOf('w1'))).get(id)?.changedSince).toBe(!not);
  });
  then(/^the history of "([^"]*)" should be "([^"]*)"$/, async (id: string, expected: string) => {
    const entries = (await service.list(id, ALL, true)).items;
    expect(entries.map((entry) => `${entry.audioVersionId ? `${entry.audioVersionId} ` : ''}${entry.state ?? 'comment'}${entry.comment === null ? '' : ` (${entry.comment})`}`).join(', ')).toBe(expected);
  });
  then(/^the history of "([^"]*)" should not be found$/, async (id: string) => {
    await expect(service.list(id, ALL, true)).rejects.toMatchObject({ status: 404 });
  });
  then(/^the entries of "([^"]*)" should be written "([^"]*)"$/, async (id: string, expected: string) => {
    expect((await service.list(id, ALL, true)).items.map((entry) => entry.via).join(', ')).toBe(expected);
  });
  then(/^the author of the entry of "([^"]*)" should be "([^"]*)" for an editor and hidden for others$/, async (id: string, author: string) => {
    expect((await service.list(id, ALL, true)).items.map((entry) => entry.createdBy)).toEqual([author]);
    expect((await service.list(id, ALL, false)).items.map((entry) => entry.createdBy)).toEqual([null]);
  });
  then(/^it should be refused with (\d+)$/, (status: string) => {
    expect(refused?.status).toBe(Number(status));
  });
  then(/^it should be refused with (\d+) naming "([^"]*)"$/, (status: string, field: string) => {
    expect(refused?.status).toBe(Number(status));
    expect((refused?.details as ValidationIssue[]).map((issue) => issue.path)).toEqual([[field]]);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'library.reviews.service.feature'))], [steps]);
