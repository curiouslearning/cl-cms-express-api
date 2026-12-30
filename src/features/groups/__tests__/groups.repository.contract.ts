import type { StepDefinitions } from 'jest-cucumber';
import { captureError } from '@test/support/service-steps';
import type { GroupManifestRecord, GroupRecord, GroupsRepository, StoredGroup } from '../groups.repository';
import type { GroupStatus } from '../groups.types';

/** Builds a fresh repository holding exactly these groups (in insertion order) and what they list, over the manifests `exists` knows. */
export type GroupsRepositoryFactory = (groups: GroupRecord[], manifests: GroupManifestRecord[], exists: (manifestId: string) => Promise<boolean>) => Promise<GroupsRepository>;

const AT = new Date('2026-12-28T10:00:00.000Z');
const BY = 'editor@curiouslearning.org';

const list = (text: string): string[] => (text === '' ? [] : text.split(', '));

const groupRow = (id: string, code: string, name = code, status: GroupStatus = 'open'): GroupRecord => ({
  id,
  code,
  name,
  description: '',
  status,
  version: 1,
  createdAt: AT,
  createdBy: BY,
  updatedAt: AT,
  updatedBy: BY,
});

/** `sw: m-1, ha: m-2` as rows of the group. */
const given = (groupId: string, text: string, at = AT): GroupManifestRecord[] =>
  list(text).map((pair) => {
    const [langCode = '', manifestId = ''] = pair.split(': ');
    return { groupId, langCode, manifestId, givenAt: at, givenBy: BY };
  });

const pairs = (manifests: readonly GroupManifestRecord[]): string => manifests.map(({ langCode, manifestId }) => `${langCode}: ${manifestId}`).join(', ');

const ids = (groups: readonly StoredGroup[]): string => groups.map(({ group }) => group.id).join(', ');

/** The contract every GroupsRepository implementation must pass (groups.repository.feature). */
export const groupsRepositoryContract =
  (factory: GroupsRepositoryFactory): StepDefinitions =>
  ({ given: givenStep, when, then, and }) => {
    let repo: GroupsRepository;
    let inserted: StoredGroup | 'code-taken' | undefined;
    let written: StoredGroup | undefined;
    let failure: unknown;
    let left: string[] | undefined;

    givenStep('a groups repository holding:', async (table: Record<string, string>[]) => {
      repo = await factory(
        table.map((row) => groupRow(row['id'] ?? '', row['code'] ?? '', row['name'], row['status'] as GroupStatus)),
        table.flatMap((row) => given(row['id'] ?? '', row['manifests'] ?? '')),
        (manifestId) => Promise.resolve(manifestId !== 'm-gone'),
      );
      failure = undefined;
    });

    then(/^all groups should be "(.*)"$/, async (expected: string) => {
      expect(ids(await repo.findAll())).toBe(expected);
    });

    and(/^the groups of the status "([^"]*)" should be "(.*)"$/, async (status: string, expected: string) => {
      expect(ids(await repo.findAll({ status: status as GroupStatus }))).toBe(expected);
    });

    and(/^the groups listing "([^"]*)" should be "(.*)"$/, async (manifestId: string, expected: string) => {
      expect(ids(await repo.findAll({ manifestId }))).toBe(expected);
    });

    and(/^the groups of the status "([^"]*)" listing "([^"]*)" should be "(.*)"$/, async (status: string, manifestId: string, expected: string) => {
      expect(ids(await repo.findAll({ status: status as GroupStatus, manifestId }))).toBe(expected);
    });

    then(/^the group "(.*)" should have the code "(.*)", the version (\d+) and the manifests "(.*)"$/, async (id: string, code: string, version: string, manifests: string) => {
      const stored = await repo.findById(id);
      expect(stored?.group).toMatchObject({ id, code, version: Number(version), createdAt: AT, createdBy: BY });
      expect(pairs(stored?.manifests ?? [])).toBe(manifests);
      expect(stored?.manifests.every(({ groupId }) => groupId === id)).toBe(true);
    });

    and(/^there should be no group "(.*)"$/, async (id: string) => {
      expect(await repo.findById(id)).toBeUndefined();
    });

    when(/^I store the group "(.*)" with the code "(.*)"$/, async (id: string, code: string) => {
      inserted = await repo.insert(groupRow(id, code));
    });

    then('the code should be reported as taken', () => {
      expect(inserted).toBe('code-taken');
    });

    when(/^I write "(.*)" at "(.*)" with the manifests "([^"]*)"$/, async (id: string, at: string, manifests: string) => {
      const when = new Date(at);
      written = await repo.write(id, ({ group }) => ({ group: { ...group, version: group.version + 1, updatedAt: when }, manifests: given(id, manifests, when) }));
      expect(pairs(written?.manifests ?? [])).toBe(manifests);
    });

    when(/^I write "(.*)" at "(.*)" with the manifests "(.*)", which is refused$/, async (id: string, at: string, manifests: string) => {
      const when = new Date(at);
      failure = await captureError(() => repo.write(id, ({ group }) => ({ group: { ...group, version: group.version + 1 }, manifests: given(id, manifests, when) })));
    });

    and(/^"(.*)" should have been given "(.*)" at "(.*)" and "(.*)" at "(.*)"$/, async (id: string, first: string, firstAt: string, second: string, secondAt: string) => {
      const manifests = (await repo.findById(id))?.manifests ?? [];
      expect(manifests.find(({ manifestId }) => manifestId === first)?.givenAt).toEqual(new Date(firstAt));
      expect(manifests.find(({ manifestId }) => manifestId === second)?.givenAt).toEqual(new Date(secondAt));
    });

    when(/^I write "(.*)" as the id "(.*)" and the code "(.*)"$/, async (id: string, otherId: string, code: string) => {
      written = await repo.write(id, ({ group, manifests }) => ({ group: { ...group, id: otherId, code, version: group.version + 1 }, manifests }));
      expect(written?.group).toMatchObject({ id });
    });

    when(/^I write "(.*)" and return nothing$/, async (id: string) => {
      written = await repo.write(id, () => undefined);
    });

    then(/^the write should answer the version (\d+)$/, (version: string) => {
      expect(written?.group.version).toBe(Number(version));
    });

    then('the write should answer no group', () => {
      expect(written).toBeUndefined();
    });

    when(/^I write "(.*)" and fail$/, async (id: string) => {
      failure = await repo
        .write(id, () => {
          throw new Error('no');
        })
        .catch((error: unknown) => error);
    });

    then(/^the write should have failed with "(.*)"$/, (message: string) => {
      expect(failure).toMatchObject({ message });
    });

    when(/^I write "(.*)" twice at once, each adding one to the version$/, async (id: string) => {
      const once = () => repo.write(id, ({ group, manifests }) => ({ group: { ...group, version: group.version + 1 }, manifests }));
      await Promise.all([once(), once()]);
    });

    when(/^I take the language "(.*)" out of every group$/, async (langCode: string) => {
      left = await repo.deleteByLanguage(langCode);
    });

    then(/^the groups that listed it should be "(.*)"$/, (groupIds: string) => {
      expect(left).toEqual(list(groupIds));
    });

    when(/^I change the group "(.*)" I read$/, async (id: string) => {
      const stored = await repo.findById(id);
      if (!stored) throw new Error('not found');
      stored.group.version = 9;
      stored.manifests.pop();
    });
  };
