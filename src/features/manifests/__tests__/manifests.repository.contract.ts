import type { StepDefinitions } from 'jest-cucumber';
import type { ManifestRecord, ManifestsRepository } from '../manifests.repository';
import type { ManifestEntry, ManifestType } from '../manifests.types';

export type ManifestsRepositoryFactory = () => Promise<ManifestsRepository>;

const manifest = (id: string, type: ManifestType, name: string, entries: ManifestEntry[] = []): ManifestRecord => ({
  id,
  type,
  name,
  langCode: type === 'language' ? 'fr' : '',
  displayName: name,
  displayNameNative: name,
  description: '',
  enabled: true,
  entries,
  updatedBy: 'editor@curiouslearning.org',
  createdAt: new Date('2026-10-01T00:00:00.000Z'),
  updatedAt: new Date('2026-10-01T00:00:00.000Z'),
});

/** The contract every ManifestsRepository implementation must pass (manifests.repository.feature). */
export const manifestsRepositoryContract =
  (factory: ManifestsRepositoryFactory): StepDefinitions =>
  ({ given, when, then, and }) => {
    let repo: ManifestsRepository;
    let result: unknown;
    let inserted: ManifestRecord | undefined;

    given('a manifests repository seeded with the fixtures', async () => {
      repo = await factory();
      result = undefined;
      inserted = undefined;
    });

    when(/^I insert the "(.*)" manifest "(.*)" named "(.*)"$/, async (type: string, id: string, name: string) => {
      inserted = manifest(id, type as ManifestType, name);
      result = await repo.insert(inserted);
      expect(result).toEqual(inserted);
    });

    when(
      /^I insert the "(.*)" manifest "(.*)" named "(.*)" with entries:$/,
      async (type: string, id: string, name: string, json: string) => {
        inserted = manifest(id, type as ManifestType, name, JSON.parse(json) as ManifestEntry[]);
        result = await repo.insert(inserted);
      },
    );

    then(/^the manifest names should be "(.*)"$/, async (names: string) => {
      expect((await repo.findAll()).map((m) => m.name).join(', ')).toBe(names);
    });

    then(/^the "(.*)" manifest ids named "(.*)" should be "(.*)"$/, async (type: string, name: string, ids: string) => {
      const rows = (await repo.findAll()).filter((m) => m.type === type && m.name === name);
      expect(rows.map((m) => m.id).join(', ')).toBe(ids);
    });

    then(/^the manifest "(.*)" should be exactly what was inserted$/, async (id: string) => {
      expect(await repo.findById(id)).toEqual(inserted);
      expect(result).toEqual(inserted);
    });

    and(/^the manifest "(.*)" entries should serialise exactly as inserted$/, async (id: string) => {
      // Key order included: responses built from the entries must be byte-for-byte the same.
      expect(JSON.stringify((await repo.findById(id))?.entries)).toBe(JSON.stringify(inserted?.entries));
    });

    then(/^the manifest "(.*)" should be named "(.*)"$/, async (id: string, name: string) => {
      expect((await repo.findById(id))?.name).toBe(name);
    });

    and(/^the manifest "(.*)" should not exist$/, async (id: string) => {
      expect(await repo.findById(id)).toBeUndefined();
    });

    when(/^I disable the manifest "(.*)" at "(.*)"$/, async (id: string, at: string) => {
      result = await repo.update(id, { enabled: false, updatedAt: new Date(at), updatedBy: 'admin@curiouslearning.org' });
    });

    then(
      /^the update should return the manifest "(.*)" disabled at "(.*)"$/,
      async (id: string, at: string) => {
        const row = result as ManifestRecord | undefined;
        expect(row?.enabled).toBe(false);
        expect(row?.updatedAt.toISOString()).toBe(at);
        expect(row?.updatedBy).toBe('admin@curiouslearning.org');
        expect(row).toEqual(await repo.findById(id));
      },
    );

    and(
      /^the manifest "(.*)" should still be named "(.*)" with (\d+) entries$/,
      async (id: string, name: string, count: string) => {
        const row = await repo.findById(id);
        expect(row?.name).toBe(name);
        expect(row?.entries).toHaveLength(Number(count));
      },
    );

    when(
      /^I replace the entries of "(.*)" with one entry for "(.*)" and "(.*)"$/,
      async (id: string, engineSlug: string, langCode: string) => {
        const entry: ManifestEntry = {
          engineSlug,
          bookSlug: '',
          langCode,
          channel: 'production',
          pinnedVersion: null,
          title: null,
          userType: null,
          cacheable: true,
        };
        result = await repo.update(id, { entries: [entry] });
      },
    );

    then(/^the manifest "(.*)" should have (\d+) entry$/, async (id: string, count: string) => {
      expect((await repo.findById(id))?.entries).toHaveLength(Number(count));
    });

    when(/^I update the manifest "(.*)" with nothing$/, async (id: string) => {
      result = await repo.update(id, {});
    });

    then('the update should return nothing', () => {
      expect(result).toBeUndefined();
    });

    and(/^there should be (\d+) manifests$/, async (count: string) => {
      expect(await repo.findAll()).toHaveLength(Number(count));
    });

    when(/^I delete the manifest "(.*)"$/, async (id: string) => {
      result = await repo.deleteById(id);
    });

    then(/^the delete should report (true|false)$/, (expected: string) => {
      expect(result).toBe(expected === 'true');
    });
  };
