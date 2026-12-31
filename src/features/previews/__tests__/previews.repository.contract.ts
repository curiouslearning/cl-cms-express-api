import type { StepDefinitions } from 'jest-cucumber';
import type { PreviewRecord, PreviewsRepository } from '../previews.repository';

export type PreviewsRepositoryFactory = () => Promise<PreviewsRepository>;

const preview = (token: string, itemId: string, expiresAt: string, channel: PreviewRecord['channel'] = 'development'): PreviewRecord => ({
  token,
  itemId,
  channel,
  zips: [
    { name: 'core', itemId: 'c0000000-0000-4000-8000-000000000002', version: 2, size: 18_950_000, storageKey: 'zips/core.zip' },
    { name: 'lang-en', itemId, version: 2, size: 42_600_000, storageKey: 'zips/lang-en.zip' },
  ],
  cacheKey: `${itemId}@2`,
  createdAt: new Date('2026-10-13T00:00:00.123Z'),
  expiresAt: new Date(expiresAt),
});

/** The contract every PreviewsRepository implementation must pass (previews.repository.feature). */
export const previewsRepositoryContract =
  (factory: PreviewsRepositoryFactory): StepDefinitions =>
  ({ given, when, then, and }) => {
    let repo: PreviewsRepository;
    let stored: PreviewRecord | undefined;
    let found: PreviewRecord | undefined;

    given('an empty previews repository', async () => {
      repo = await factory();
      stored = undefined;
      found = undefined;
    });

    const store = async (token: string, itemId: string, expiresAt: string): Promise<void> => {
      stored = preview(token, itemId, expiresAt);
      expect(await repo.insert(stored)).toEqual(stored);
    };

    and(/^the preview "(.*)" for item "(.*)" expiring at "(.*)"$/, store);
    when(/^the preview "(.*)" is stored again for item "(.*)" expiring at "(.*)"$/, store);

    when(/^the draft preview "(.*)" for the document "(.*)" expiring at "(.*)" is stored$/, async (token: string, contentId: string, expiresAt: string) => {
      stored = preview(token, contentId, expiresAt, 'draft');
      expect(await repo.insert(stored)).toEqual(stored);
    });

    const ITEM = 'c0000000-0000-4000-8000-000000000003';
    given(/^a preview "(.*)" that ended at "(.*)" and a preview "(.*)" that ends at "(.*)"$/, async (ended: string, endedAt: string, live: string, endsAt: string) => {
      await store(live, ITEM, endsAt);
      await store(ended, ITEM, endedAt);
    });

    when(/^the preview "(.*)" is stored at "(.*)"$/, async (token: string, at: string) => {
      await repo.insert({ ...preview(token, ITEM, '2026-10-13T00:30:00.000Z'), createdAt: new Date(at) });
    });

    // Looked up at a time before any of them ended, so a missing one was removed.
    then(/^the previews still held should be "(.*)"$/, async (tokens: string) => {
      const held: string[] = [];
      for (const token of ['tok-1', 'tok-old', 'tok-live', 'tok-new']) {
        if (await repo.findByToken(token, new Date('2026-10-12T00:00:00.000Z'))) held.push(token);
      }
      expect(held.join(', ')).toBe(tokens);
    });

    when(/^I look up "(.*)" at "(.*)"$/, async (token: string, at: string) => {
      found = await repo.findByToken(token, new Date(at));
    });

    then('I should get the preview exactly as stored', () => {
      expect(found).toEqual(stored);
      // Key order included: the zips are served back as JSON.
      expect(JSON.stringify(found?.zips)).toBe(JSON.stringify(stored?.zips));
    });

    then('I should get nothing', () => {
      expect(found).toBeUndefined();
    });
  };
