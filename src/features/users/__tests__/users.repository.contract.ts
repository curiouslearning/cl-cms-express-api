import type { StepDefinitions } from 'jest-cucumber';
import type { Role } from '@/shared/auth/auth';
import type { UserRecord, UsersRepository, UserUpdate } from '../users.repository';

export type UsersRepositoryFactory = () => Promise<UsersRepository>;

let nextId = 0;
const freshId = (): string => `c0000000-0000-4000-8000-${String(++nextId).padStart(12, '0')}`;

const user = (email: string, role: Role, createdAt: string, id: string = freshId()): UserRecord => ({
  id,
  email,
  role,
  note: null,
  addedBy: 'admin@curiouslearning.org',
  autoAddManifest: null,
  reviewLanguages: null,
  createdAt: new Date(createdAt),
  deactivatedAt: null,
  deactivatedBy: null,
});

/** The contract every UsersRepository implementation must pass (users.repository.feature). */
export const usersRepositoryContract =
  (factory: UsersRepositoryFactory): StepDefinitions =>
  ({ given, when, then, and }) => {
    let repo: UsersRepository;
    let result: unknown;
    let outcomes: unknown[] = [];

    given('a users repository seeded with the fixtures', async () => {
      repo = await factory();
      result = undefined;
      outcomes = [];
    });

    then(/^the allowlisted emails should be "(.*)"$/, async (emails: string) => {
      expect((await repo.findAll()).map((u) => u.email).join(', ')).toBe(emails);
    });

    and(/^looking up "(.*)" should find the role "(.*)"$/, async (email: string, role: string) => {
      expect((await repo.findByEmail(email))?.role).toBe(role);
    });

    and(/^looking up "(.*)" should find nothing$/, async (email: string) => {
      expect(await repo.findByEmail(email)).toBeUndefined();
    });

    when(/^I allowlist "(.*)" as "(.*)" at "(.*)"$/, async (email: string, role: string, at: string) => {
      result = await repo.insert(user(email, role as Role, at));
    });

    when(/^I allowlist "(.*)" with the id "(.*)"$/, async (email: string, id: string) => {
      result = await repo.insert(user(email, 'user', '2026-12-02T00:00:00.000Z', id));
    });

    then(/^"(.*)" should have the id "(.*)"$/, async (email: string, id: string) => {
      expect((await repo.findByEmail(email))?.id).toBe(id);
    });

    and('no user should be deactivated', async () => {
      const rows = await repo.findAll();
      expect(rows.filter((row) => row.deactivatedAt !== null || row.deactivatedBy !== null)).toEqual([]);
    });

    then(/^the insert should return "(.*)"$/, async (email: string) => {
      expect(result).toEqual(await repo.findByEmail(email));
      expect((result as UserRecord | undefined)?.email).toBe(email);
    });

    and(/^"(.*)" should have been added at "(.*)"$/, async (email: string, at: string) => {
      expect((await repo.findByEmail(email))?.createdAt.toISOString()).toBe(at);
    });

    then('the insert should be refused', () => {
      expect(result).toBeUndefined();
    });

    when(/^two requests allowlist "(.*)" at the same time$/, async (email: string) => {
      outcomes = await Promise.all([
        repo.insert(user(email, 'user', '2026-10-13T00:00:00.000Z')),
        repo.insert(user(email, 'admin', '2026-10-13T00:00:00.000Z')),
      ]);
    });

    then(/^exactly one (?:insert|change) should succeed$/, () => {
      expect(outcomes.filter((outcome) => outcome !== undefined)).toHaveLength(1);
    });

    when(/^I change the role of "([^"]*)" to "([^"]*)"(?: expecting the role "([^"]*)")?$/, async (email: string, role: string, expected?: string) => {
      result = await repo.update(email, { role: role as Role }, { role: expected as Role | undefined });
    });

    when(/^two requests change "(.*)" from "(.*)" at the same time$/, async (email: string, from: string) => {
      outcomes = await Promise.all([
        repo.update(email, { role: 'asset-reviewer', reviewLanguages: ['fr'] }, { role: from as Role }),
        repo.update(email, { role: 'contributor', reviewLanguages: null }, { role: from as Role }),
      ]);
    });

    when(/^I change "(.*)" to the role "(.*)" with the review languages (\[.*\]|null)$/, async (email: string, role: string, json: string) => {
      result = await repo.update(email, { role: role as Role, reviewLanguages: JSON.parse(json) as string[] | null });
    });

    when(/^I give "(.*)" the review languages (\[.*\]|null) expecting (\[.*\])$/, async (email: string, json: string, expected: string) => {
      result = await repo.update(email, { reviewLanguages: JSON.parse(json) as string[] | null }, { reviewLanguages: JSON.parse(expected) as string[] });
    });

    when(/^two requests change the review languages of "(.*)" from (\[.*\]) at the same time$/, async (email: string, json: string) => {
      const reviewLanguages = JSON.parse(json) as string[];
      outcomes = await Promise.all([
        repo.update(email, { reviewLanguages: ['fr'] }, { reviewLanguages }),
        repo.update(email, { reviewLanguages: ['fr', 'es', 'de'] }, { reviewLanguages }),
      ]);
    });

    when(/^the language "(.*)" is taken from every reviewer$/, async (code: string) => {
      result = await repo.removeReviewLanguage(code);
    });

    then(/^it should have been taken from "(.*)"$/, async (emails: string) => {
      const people = await Promise.all(emails.split(', ').filter(Boolean).map((email) => repo.findByEmail(email)));
      expect(result).toEqual(people.map((row) => row?.id).sort());
    });

    when(/^I change "(.*)" to an asset reviewer of (\[.*\]) and then add "(.*)" to my list$/, async (email: string, json: string, code: string) => {
      const mine = JSON.parse(json) as string[];
      await repo.update(email, { role: 'asset-reviewer', reviewLanguages: mine });
      mine.push(code);
    });

    then(/^the stored review languages of "(.*)" should be (\[.*\]|null)$/, async (email: string, json: string) => {
      expect((await repo.findByEmail(email))?.reviewLanguages).toEqual(JSON.parse(json));
    });

    when(/^I update "([^"]*)" with nothing(?: expecting the role "([^"]*)")?$/, async (email: string, expected?: string) => {
      result = await repo.update(email, {}, { role: expected as Role | undefined });
    });

    then(/^the update should return "(.*)" with the role "(.*)"$/, async (email: string, role: string) => {
      const { after } = result as UserUpdate;
      expect(after).toEqual(await repo.findByEmail(email));
      expect(after.role).toBe(role);
    });

    // Git Issue #178: what the audit log says a person had before.
    then(/^the update should have replaced the role "(.*)" and the review languages (\[.*\]|null)$/, (role: string, json: string) => {
      expect((result as UserUpdate).before).toMatchObject({ role, reviewLanguages: JSON.parse(json) as string[] | null });
    });

    when(/^two requests make "(.*)" an "(.*)" and a "(.*)" at the same time$/, async (email: string, one: string, other: string) => {
      outcomes = await Promise.all([one, other].map((role) => repo.update(email, { role: role as Role })));
    });

    then(/^one change should have replaced the role "(.*)" and the other what the first one wrote$/, (role: string) => {
      const [a, b] = outcomes as [UserUpdate, UserUpdate];
      const [first, second] = a.before.role === role ? [a, b] : [b, a];
      expect(first.before.role).toBe(role);
      expect(second.before).toEqual(first.after);
    });

    then('the update should return nothing', () => {
      expect(result).toBeUndefined();
    });

    const ADMIN_ID = 'b1000000-0000-4000-8000-000000000001';
    const entry = (role: Role, addedBy: string, at: string) => ({
      role,
      note: null,
      autoAddManifest: null,
      reviewLanguages: null,
      addedBy,
      createdAt: new Date(at),
    });

    when(/^I deactivate "(.*)" at "(.*)" by "(.*)"$/, async (email: string, at: string, by: string) => {
      result = await repo.deactivate(email, { at: new Date(at), by });
    });

    given(/^"(.*)" is deactivated$/, async (email: string) => {
      expect(await repo.deactivate(email, { at: new Date('2026-12-02T09:00:00.000Z'), by: ADMIN_ID })).toBeDefined();
    });

    then(/^the deactivation should return "(.*)" deactivated at "(.*)" by "(.*)"$/, async (email: string, at: string, by: string) => {
      expect(result).toEqual(await repo.findByEmail(email));
      expect(result).toMatchObject({ email, deactivatedBy: by });
      expect((result as UserRecord).deactivatedAt?.toISOString()).toBe(at);
    });

    then(/^the deactivation should return the role "(.*)" and the review languages (\[.*\])$/, (role: string, json: string) => {
      expect(result).toMatchObject({ role, reviewLanguages: JSON.parse(json) as unknown });
    });

    then('the deactivation should return nothing', () => {
      expect(result).toBeUndefined();
    });

    and(/^"(.*)" should be deactivated at "(.*)" by "(.*)"$/, async (email: string, at: string, by: string) => {
      const row = await repo.findByEmail(email);
      expect(row?.deactivatedAt?.toISOString()).toBe(at);
      expect(row?.deactivatedBy).toBe(by);
    });

    when(/^I look up the ids "(.*)"$/, async (ids: string) => {
      result = await repo.findByIds(ids.split(', '));
    });

    when('I look up no ids', async () => {
      result = await repo.findByIds([]);
    });

    then(/^the users found should be "(.*)"$/, (emails: string) => {
      expect((result as UserRecord[]).map((row) => row.email).join(', ')).toBe(emails);
    });

    when(
      /^I reactivate "(.*)" as "(.*)" added by "(.*)" at "(.*)"$/,
      async (email: string, role: string, addedBy: string, at: string) => {
        result = await repo.reactivate(email, entry(role as Role, addedBy, at));
      },
    );

    then(/^the reactivation should return "(.*)" with the role "(.*)"$/, async (email: string, role: string) => {
      expect(result).toEqual(await repo.findByEmail(email));
      expect(result).toMatchObject({ email, role, deactivatedAt: null, deactivatedBy: null });
    });

    then('the reactivation should return nothing', () => {
      expect(result).toBeUndefined();
    });

    when(/^two requests deactivate "(.*)" at the same time$/, async (email: string) => {
      const at = new Date('2026-12-02T10:00:00.000Z');
      outcomes = await Promise.all([repo.deactivate(email, { at, by: ADMIN_ID }), repo.deactivate(email, { at, by: ADMIN_ID })]);
    });

    when(/^two requests reactivate "(.*)" at the same time$/, async (email: string) => {
      outcomes = await Promise.all([
        repo.reactivate(email, entry('user', 'admin@curiouslearning.org', '2026-12-02T10:00:00.000Z')),
        repo.reactivate(email, entry('admin', 'admin@curiouslearning.org', '2026-12-02T10:00:00.000Z')),
      ]);
    });

    when(/^"([^"]*)" (demotes|removes|adds|brings back) "([^"]*)"$/, async (by: string, what: string, email: string) => {
      const caller = (await repo.findByEmail(by))?.id ?? '';
      result = await adminWrite(what, email, caller);
    });

    const adminWrite = (what: string, email: string, by: string): Promise<unknown> => {
      const at = '2026-12-28T10:00:00.000Z';
      if (what === 'demotes') return repo.update(email, { role: 'user' }, undefined, by).then((done) => (typeof done === 'object' ? done.after : done));
      if (what === 'removes') return repo.deactivate(email, { at: new Date(at), by });
      if (what === 'adds') return repo.insert(user(email, 'user', at), by);
      return repo.reactivate(email, entry('user', 'admin@curiouslearning.org', at), by);
    };

    then('it should be refused for the sake of the admins', () => {
      expect(result).toBe('no-admin');
    });

    then(/^"(.*)" should be written$/, (email: string) => {
      expect((result as UserRecord | undefined)?.email).toBe(email);
    });

    /** The active admins left after each round. */
    let adminsLeft: number[] = [];

    when(/^two admins (demote|remove) each other at the same time, (\d+) times$/, async (what: string, times: string) => {
      adminsLeft = [];
      for (let i = 0; i < Number(times); i += 1) {
        const [a, b] = [user(`a${String(i)}@example.org`, 'admin', '2026-12-28T00:00:00.000Z'), user(`b${String(i)}@example.org`, 'admin', '2026-12-28T00:00:00.000Z')];
        await repo.insert(a);
        await repo.insert(b);
        // Whoever was an admin before this round is staff now, so these two are the only ones.
        for (const row of await repo.findAll()) {
          if (row.role === 'admin' && row.deactivatedAt === null && row.id !== a.id && row.id !== b.id) await repo.update(row.email, { role: 'user' });
        }
        await Promise.all([adminWrite(`${what}s`, b.email, a.id), adminWrite(`${what}s`, a.email, b.id)]);
        adminsLeft.push((await repo.findAll()).filter((row) => row.role === 'admin' && row.deactivatedAt === null).length);
      }
    });

    then('one admin should be left every time', () => {
      expect(adminsLeft.length).toBeGreaterThan(0);
      expect(adminsLeft.filter((left) => left !== 1)).toEqual([]);
    });

    then('exactly one write should succeed', () => {
      expect(outcomes.filter((outcome) => outcome !== undefined)).toHaveLength(1);
    });

    when(/^I reassign the auto-add target "(.*)" to "(.*)"$/, async (from: string, to: string) => {
      await repo.reassignAutoAddManifest(from, to);
    });

    when(/^I reassign the auto-add target "(.*)" to nothing$/, async (from: string) => {
      await repo.reassignAutoAddManifest(from, null);
    });

    /** The users whose auto-add target moves, in the order they were stored: an admin is last. */
    let moving: string[] = [];
    let target = '';
    let failures: unknown[] = [];

    given(/^(\d+) users and then an admin auto-add to "(.*)"$/, async (count: string, manifest: string) => {
      target = manifest;
      failures = [];
      const rows = Array.from({ length: Number(count) }, (_, i) => user(`m${String(i)}@example.org`, 'user', '2026-12-28T00:00:00.000Z'));
      rows.push(user('zz-admin@example.org', 'admin', '2026-12-28T00:00:00.000Z'));
      for (const row of rows) await repo.insert({ ...row, autoAddManifest: manifest });
      moving = rows.map((row) => row.email);
    });

    when(/^that target is reassigned while users are changed, (\d+) times$/, async (times: string) => {
      for (let i = 0; i < Number(times); i += 1) {
        const next = `d0000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
        const changed = moving.slice(i * 5, i * 5 + 5);
        const writes = await Promise.allSettled([
          repo.reassignAutoAddManifest(target, next),
          ...changed.map(async (email) => {
            expect(await repo.update(email, { note: next }, undefined, ADMIN_ID)).toMatchObject({ after: { email, note: next } });
          }),
        ]);
        failures.push(...writes.flatMap((write) => (write.status === 'rejected' ? [write.reason as unknown] : [])));
        target = next;
      }
    });

    then('every change should have succeeded and every user should have the last target', async () => {
      expect(failures).toEqual([]);
      const rows = (await repo.findAll()).filter((row) => moving.includes(row.email));
      expect(rows).toHaveLength(moving.length);
      expect(rows.filter((row) => row.autoAddManifest !== target)).toEqual([]);
    });

    then(/^"(.*)" should auto-add to "(.*)"$/, async (email: string, target: string) => {
      expect((await repo.findByEmail(email))?.autoAddManifest).toBe(target);
    });

    then(/^"(.*)" should auto-add to nothing$/, async (email: string) => {
      expect((await repo.findByEmail(email))?.autoAddManifest).toBeNull();
    });
  };
