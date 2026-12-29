import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { AppError } from '@/shared/http/errors';
import { captureError } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import { createMockGroupsRepository } from '../groups.repository.mock';
import { createGroupsService, type GroupChange, type GroupsService, type ListedManifest } from '../groups.service';
import type { Group } from '../groups.types';
import { groupCodeSchema } from '../groups.validation';

const at = (time: string): Date => new Date(`2026-12-29T${time}:00.000Z`);

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let service: GroupsService;
  let manifests: ListedManifest[] = [];
  let clock = at('10:00');
  let ids = 0;
  let change: GroupChange | undefined;
  let raised: unknown;

  const attempt = async (time: string | undefined, run: () => Promise<GroupChange>): Promise<void> => {
    if (time !== undefined) clock = at(time);
    change = undefined;
    raised = await captureError(async () => {
      change = await run();
    });
  };
  const group = (): Group => {
    if (raised instanceof Error) throw raised;
    if (change === undefined) throw new Error('No change was made');
    return change.group;
  };
  const listed = (of: Group): string =>
    of.manifests
      .map((row) => `${row.langCode}: ${row.manifestId} (${row.name}, ${row.purpose}, ${row.state}, v${String(row.version)}) by ${row.givenBy} at ${row.givenAt.slice(11, 16)}`)
      .join('; ');
  const make = (by: string, name: string, code: string, time: string) =>
    attempt(time, async () => ({ group: await service.create({ code, name }, by), stored: true }));

  given('the manifests:', (table: Record<string, string>[]) => {
    manifests = table.map((row) => ({ ...row, version: Number(row['version']) }) as unknown as ListedManifest);
    ids = 0;
    service = createGroupsService({
      repository: createMockGroupsRepository(),
      manifests: (wanted) => Promise.resolve(manifests.filter(({ id }) => wanted.includes(id))),
      now: () => clock,
      newId: () => `g-${String((ids += 1))}`,
    });
  });

  given(/^"(.*)" made the group "(.*)" named "(.*)" with the code "(.*)" at (\S+)$/, async (by: string, id: string, name: string, code: string, time: string) => {
    await make(by, name, code, time);
    expect(group().id).toBe(id);
  });

  when(/^"(.*)" makes a group named "(.*)" with the code "(.*)" at (\S+)$/, make);

  then(
    /^the group should be "(.*)" named "(.*)", open, at version (\d+), made and changed by "(.*)" at (\S+)$/,
    (code: string, name: string, version: string, by: string, time: string) => {
      const when = at(time).toISOString();
      expect(group()).toMatchObject({ code, name, description: '', status: 'open', version: Number(version), createdBy: by, createdAt: when, updatedBy: by, updatedAt: when });
    },
  );

  then(/^the group should list "(.*)"$/, (expected: string) => {
    expect(listed(group())).toBe(expected);
  });

  and(/^the group should be at version (\d+), changed by "(.*)" at (\S+)$/, (version: string, by: string, time: string) => {
    expect(group()).toMatchObject({ version: Number(version), updatedBy: by, updatedAt: at(time).toISOString() });
  });

  and(/^the group should be named "(.*)" and described "(.*)"$/, (name: string, description: string) => {
    expect(group()).toMatchObject({ name, description });
  });

  const give = (by: string, manifestId: string, id: string, time: string) => attempt(time, () => service.give(id, manifestId, undefined, by));
  given(/^"(.*)" gave "(.*)" to "(.*)" at (\S+)$/, async (by: string, manifestId: string, id: string, time: string) => {
    await give(by, manifestId, id, time);
    expect(raised).toBeUndefined();
  });
  when(/^"(.*)" gives "([^"]*)" to "([^"]*)" at (\S+)$/, give);
  when(/^"(.*)" takes "([^"]*)" from "([^"]*)" at (\S+)$/, (by: string, manifestId: string, id: string, time: string) =>
    attempt(time, () => service.take(id, manifestId, undefined, by)),
  );
  when(/^"(.*)" changes "(.*)" at (\S+) to the name "(.*)" and the description "(.*)"$/, (by: string, id: string, time: string, name: string, description: string) =>
    attempt(time, () => service.update(id, { name, description }, by)),
  );

  const close = (by: string, id: string, time: string) => attempt(time, () => service.update(id, { status: 'closed' }, by));
  given(/^"(.*)" closed "(.*)" at (\S+)$/, close);
  when(/^"(.*)" closes "(.*)" at (\S+)$/, close);
  when(/^"(.*)" reopens "(.*)" at (\S+) with the name "(.*)"$/, (by: string, id: string, time: string, name: string) =>
    attempt(time, () => service.update(id, { status: 'open', name }, by)),
  );

  then(/^the group should be (open|closed) at version (\d+)$/, (status: string, version: string) => {
    expect(group()).toMatchObject({ status, version: Number(version) });
  });

  then(/^the groups that are "(open|closed)" should be "(.*)"$/, async (status: 'open' | 'closed', expected: string) => {
    expect((await service.list({ status })).map(({ id }) => id).join(', ')).toBe(expected);
  });

  // One step for every row: an outline's step definition is chosen by its first example.
  when(
    /^"([^"]*)" (renames|gives|takes)(?: "([^"]*)" (?:to|from))? "([^"]*)" based on version (\d+)$/,
    (by: string, what: string, manifestId: string | undefined, id: string, version: string) =>
      attempt(undefined, () => {
        const expected = Number(version);
        if (manifestId === undefined) return service.update(id, { name: 'Other', expectedVersion: expected }, by);
        return what === 'gives' ? service.give(id, manifestId, expected, by) : service.take(id, manifestId, expected, by);
      }),
  );

  and(/^the change should have replaced "(.*)"$/, (manifestId: string) => {
    expect(change?.replaced).toBe(manifestId);
  });

  then('nothing should have been stored', () => {
    expect(group()).toBeDefined();
    expect(change?.stored).toBe(false);
  });

  then(/^the change should be refused with (\d+) "(.*)"$/, (status: string, code: string) => {
    expect(raised).toBeInstanceOf(AppError);
    expect(raised).toMatchObject({ status: Number(status), code });
  });

  and(/^the refusal should give the version (\d+)$/, (version: string) => {
    expect((raised as AppError).details).toEqual({ version: Number(version) });
  });

  and(/^the stored group "(.*)" should be at version (\d+)$/, async (id: string, version: string) => {
    expect((await service.get(id)).version).toBe(Number(version));
  });

  then(/^the groups that list "(.*)" should be "(.*)"$/, async (manifestId: string, expected: string) => {
    expect((await service.list({ manifestId })).map(({ id }) => id).join(', ')).toBe(expected);
  });

  and(/^every group should be "(.*)"$/, async (expected: string) => {
    expect((await service.list({})).map(({ id }) => id).join(', ')).toBe(expected);
  });

  and(/^reading "(.*)" should be refused with (\d+)$/, async (id: string, status: string) => {
    expect(await captureError(() => service.get(id))).toMatchObject({ status: Number(status) });
  });

  given(/^the manifest "(.*)" is gone$/, (id: string) => {
    manifests = manifests.filter((manifest) => manifest.id !== id);
  });

  then(/^reading "(.*)" should list "(.*)"$/, async (id: string, expected: string) => {
    expect(listed(await service.get(id))).toBe(expected);
  });

  then(/^the code "(.*)" should be (accepted|refused)$/, (code: string, answer: string) => {
    expect(groupCodeSchema.safeParse(code).success).toBe(answer === 'accepted');
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'groups.service.feature'))], [steps]);
