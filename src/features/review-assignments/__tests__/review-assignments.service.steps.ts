import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { ZodError } from 'zod';
import { createMockUnitOfWork } from '@/shared/data/unit-of-work';
import { AppError, type ValidationIssue } from '@/shared/http/errors';
import { captureError } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import { createMockReviewAssignmentsRepository } from '../review-assignments.repository.mock';
import type { ReviewAssignmentsRepository } from '../review-assignments.repository';
import { createReviewAssignmentsService, type LiveItem, type ReviewAssignmentsService, type SelectedAsset } from '../review-assignments.service';
import type { Assignment, AssignmentCheck } from '../review-assignments.types';
import { createAssignmentSchema, listAssignmentsQuerySchema, updateAssignmentSchema } from '../review-assignments.validation';

interface FakeAsset {
  id: string;
  type: 'word' | 'grapheme';
  text: string;
  deleted: boolean;
  /** Bumped with every change of the content. */
  marker: number;
  /** By sound id, or '-' for a word's one: the version it serves. */
  recordings: Map<string, string>;
  state?: string;
}

const ED = { email: 'ed@example.org' };
const EDITOR = { id: 'ed', names: true };
const READER = { id: 'con', names: false };
const words = (list: string): string[] => (list === '' ? [] : list.split(' '));

const steps: StepDefinitions = ({ given, when, then }) => {
  let clock: Date;
  let assets: FakeAsset[];
  let editors: Set<string>;
  let repository: ReviewAssignmentsRepository;
  let service: ReviewAssignmentsService;
  let languageGone: boolean;
  let ids: number;
  let current: string;
  let leftOut: number;
  let raised: unknown;

  const asset = (id: string): FakeAsset => {
    const found = assets.find((one) => one.id === id);
    if (!found) throw new Error(`No asset ${id}`);
    return found;
  };
  const markerOf = ({ id, marker }: FakeAsset): string => `${id}:${String(marker)}`;
  const live = (id: string): LiveItem | undefined => {
    const one = asset(id);
    if (one.deleted) return undefined;
    return {
      text: one.text,
      gloss: `gloss of ${id}`,
      imageUrl: one.type === 'grapheme' ? `/image/${id}` : null,
      contentMarker: markerOf(one),
      recordings: [...one.recordings].map(([sound, version]) => ({ soundId: sound === '-' ? null : sound, label: sound === '-' ? null : `/${sound}/`, audioVersionId: version, fileUrl: `/file/${version}` })),
    };
  };
  const person = (id: string) => ({ id, email: `${id}@example.org` });
  let nextVersion = 0;
  // A version id must look like one: the schema takes only UUIDs.
  const version = (): string => `10000000-0000-4000-8000-${String(++nextVersion).padStart(12, '0')}`;

  given(/^it is "(.*)"$/, (now: string) => {
    clock = new Date(now);
  });

  given(/^the language "sw", "Swahili", with the words "(.*)", all recorded but "(.*)"$/, (list: string, unrecorded: string) => {
    assets = words(list).map((id) => ({ id, type: 'word', text: id, deleted: false, marker: 1, recordings: new Map(id === unrecorded ? [] : [['-', version()]]) }));
    editors = new Set();
    languageGone = false;
    ids = 0;
    current = '';
    leftOut = -1;
    raised = undefined;
    repository = createMockReviewAssignmentsRepository({ languageExists: () => Promise.resolve(!languageGone) });
    service = createReviewAssignmentsService({
      repository,
      library: {
        select: (_language, { type, review, from, to }) =>
          Promise.resolve(
            assets
              .filter((one) => one.type === type && !one.deleted && (review === undefined || (one.state ?? 'notReviewed') === review))
              .slice(from - 1, to)
              .map((one): SelectedAsset => ({ id: one.id, type: one.type, recordings: [...one.recordings.keys()].map((sound) => (sound === '-' ? null : sound)) })),
          ),
        texts: () => Promise.resolve(new Map(assets.map(({ id, text, deleted }) => [id, { text, deleted }]))),
        item: (id) => Promise.resolve(live(id)),
      },
      language: (code) => Promise.resolve(code === 'sw' ? { displayName: 'Swahili' } : undefined),
      assignable: () => Promise.resolve([...editors].map(person)),
      people: (list) => Promise.resolve(list.map((id) => ({ ...person(id), canReview: editors.has(id) }))),
      now: () => clock,
      generateId: () => `id-${String(++ids)}`,
    });
  });
  given(/^the letter "(.*)" with the recorded sounds "(.*)" and the unrecorded sound "(.*)"$/, (id: string, recorded: string) => {
    assets.push({ id, type: 'grapheme', text: id, deleted: false, marker: 1, recordings: new Map(words(recorded).map((sound) => [sound, version()])) });
  });
  given(/^the editors "(.*)" and "(.*)"$/, (...both: string[]) => {
    editors = new Set(both.slice(0, 2));
  });

  const attempt = async (run: () => Promise<unknown>): Promise<void> => {
    raised = await captureError(run);
  };
  const body = (more: Record<string, unknown> = {}): Record<string, unknown> => ({ language: 'sw', selection: { type: 'word', from: 1, to: 1 }, checklist: 'text', dueOn: '2027-01-15', reviewerId: 'ann', ...more });
  /** What the routes do: parse, then create. */
  const assign = (more: Record<string, unknown> = {}, email?: string): Promise<void> =>
    attempt(async () => {
      const { reviewerId, ...input } = createAssignmentSchema.parse(body(more));
      const { assignment, leftOut: left } = await service.create({ ...input, reviewer: email === undefined ? { id: reviewerId } : { email } }, ED);
      current = assignment.id;
      leftOut = left;
    });
  const get = async (viewer = EDITOR) => service.get(current, viewer);
  const mustHaveStored = (): void => {
    if (raised instanceof Error) throw raised;
  };
  const nameOf = (assetId: string, { subject, soundId }: Pick<AssignmentCheck, 'subject' | 'soundId'>): string => (subject === 'text' ? assetId : `${assetId}/${soundId ?? '-'}`);
  const namesOf = (items: readonly { assetId: string; checks: AssignmentCheck[] }[]): string => items.flatMap(({ assetId, checks }) => checks.map((check) => nameOf(assetId, check))).join(', ');
  const checkId = async (name: string): Promise<string> => {
    const found = (await get()).items.flatMap(({ assetId, checks }) => checks.map((check) => ({ id: check.id, name: nameOf(assetId, check) }))).find((check) => check.name === name);
    if (!found) throw new Error(`No check ${name}`);
    return found.id;
  };

  when(/^(words|letters) (\d+) to (\d+) of "sw"(?: in the state "(.*)")? are assigned to "(.*)" with the (checklist|title) "(.*)"$/, async (kind: string, from: string, to: string, review: string | undefined, reviewerId: string, field: string, value: string) => {
    await assign({ selection: { type: kind === 'words' ? 'word' : 'grapheme', from: Number(from), to: Number(to), ...(review ? { review } : {}) }, reviewerId, [field]: value });
    mustHaveStored();
  });
  when(/^the word "(.*)" is added after "(.*)"$/, (id: string, after: string) => {
    assets.splice(assets.findIndex((one) => one.id === after) + 1, 0, { id, type: 'word', text: id, deleted: false, marker: 1, recordings: new Map() });
  });
  given(/^"(.*)" and "(.*)" are the words with a problem$/, (...both: string[]) => {
    for (const id of both.slice(0, 2)) asset(id).state = 'problemFound';
  });
  when(/^a review is assigned with (.*)$/, async (change: string) => {
    const [, from, to] = /^words (\d+) to (\d+)/u.exec(change) ?? [];
    const [, named] = /"(.*)"/u.exec(change) ?? [];
    if (from !== undefined) return assign({ selection: { type: 'word', from: Number(from), to: Number(to) }, checklist: change.endsWith('audio only') ? 'audio' : 'text' });
    if (change === 'a due date of yesterday') return assign({ dueOn: '2026-12-29' });
    if (change === 'a due date of today') return assign({ dueOn: '2026-12-30' });
    if (change.startsWith('the reviewer by email')) return assign({}, `${named ?? ''}@example.org`);
    if (change.startsWith('the reviewer')) return assign({ reviewerId: named });
    if (change.startsWith('the language')) return assign({ language: named });
    languageGone = true;
    return assign();
  });

  then(/^the assignment should hold "(.*)"$/, async (expected: string) => {
    expect(namesOf((await get()).items)).toBe(expected);
  });
  then(/^its title should be "(.*)"$/, async (title: string) => {
    expect((await get()).title).toBe(title);
  });
  then(/^it should be due "(.*)", made by "(.*)"$/, async (dueOn: string, createdBy: string) => {
    expect(await get()).toMatchObject({ dueOn, createdBy, language: 'sw', kind: 'asset', createdAt: '2026-12-30T10:00:00.000Z' });
  });
  then(/^(\d+) items? should be left out$/, (count: string) => {
    expect(leftOut).toBe(Number(count));
  });
  then('it should be stored', () => {
    mustHaveStored();
  });
  then('there should be no assignment', async () => {
    expect(await repository.findAll()).toEqual([]);
  });

  /** The status a route answers, and the field a client is pointed to. */
  const problemOf = (error: unknown): { status: number; field: string; code?: string } => {
    if (error instanceof ZodError) return { status: 400, field: error.issues[0]?.path.join('.') ?? '' };
    if (error instanceof AppError) return { status: error.status, field: (error.details as ValidationIssue[] | undefined)?.[0]?.path.join('.') ?? '', code: error.code };
    throw error instanceof Error ? error : new Error('nothing was refused');
  };
  then(/^it should be refused with (\d+)$/, (status: string) => {
    expect(problemOf(raised).status).toBe(Number(status));
  });
  then(/^it should be refused with (\d+) naming "(.*)"$/, (status: string, field: string) => {
    expect(problemOf(raised)).toMatchObject({ status: Number(status), field });
  });

  const change = (input: unknown, id = current): Promise<void> => attempt(() => service.update(id, updateAssignmentSchema.parse(input), ED).then(() => undefined));
  when(/^the title is changed to "(.*)", the date to "(.*)" and the reviewer to "(.*)"$/, async (title: string, dueOn: string, reviewerId: string) => {
    await change({ title, dueOn, reviewerId });
    mustHaveStored();
  });
  when(/^the assignment is changed with (.*)$/, (input: string) => change(JSON.parse(input)));
  when('an assignment that does not exist is changed', () => change({ title: 'New' }, 'id-none'));
  given(/^"(.*)" is no longer an editor$/, (id: string) => {
    editors.delete(id);
  });
  then(/^its reviewer should be "(.*)", who (can|cannot) review$/, async (id: string, can: string) => {
    expect((await get()).reviewer).toEqual({ ...person(id), canReview: can === 'can' });
  });

  /** Answered straight in the store: what an answer checks is told by its own scenarios. */
  const store = async (names: string): Promise<void> => {
    const { reviewer } = await get();
    for (const name of names.split(', ')) {
      const answer = { assignmentId: current, checkId: await checkId(name), reviewerId: reviewer?.id ?? '', verdict: 'ok' as const, comment: null, audioVersionId: null, answeredAt: clock, answeredBy: '' };
      expect(await createMockUnitOfWork().run((unit) => repository.answer(answer, unit))).toBe('answered');
    }
  };
  given(/^the checks? "(.*)" (?:was|were) answered$/, store);
  then(/^(\d+) of (\d+) items should be done$/, async (done: string, items: string) => {
    expect((await get()).progress).toMatchObject({ done: Number(done), items: Number(items) });
  });
  then(/^it should be "(.*)"$/, async (state: string) => {
    expect((await get()).state).toBe(state);
  });

  // Reading (T004)

  given('these assignments of one word each:', async (table: Record<string, string>[]) => {
    for (const { title, reviewer, due, then: after } of table) {
      await assign({ title, reviewerId: reviewer, dueOn: due });
      mustHaveStored();
      if (after === 'answered') await store('w1');
      if (after === 'cancelled') await change({ cancelled: true });
    }
  });
  const list = async (query: unknown, viewer = EDITOR) => service.list(listAssignmentsQuerySchema.parse(query), viewer);
  const titles = (items: readonly Assignment[]): string => items.map(({ title }) => title).join(', ');
  then(/^the list should be "(.*)"$/, async (expected: string) => {
    expect(titles((await list({})).items)).toBe(expected);
  });
  then(/^the list with (\{.*\})(?: read by "(.*)")? should be "(.*)" of (\d+)$/, async (query: string, reader: string | undefined, expected: string, total: string) => {
    const page = await list(JSON.parse(query), { id: reader ?? 'ed', names: true });
    expect({ titles: titles(page.items), total: page.total }).toEqual({ titles: expected, total: Number(total) });
  });
  then(/^an editor should read the reviewer "(.*)" and the author "(.*)", in the list and in the assignment$/, async (reviewer: string, createdBy: string) => {
    const names = { reviewer: { ...person(reviewer), canReview: true }, createdBy };
    expect(await get()).toMatchObject(names);
    expect((await list({})).items).toMatchObject([names]);
  });
  then('anyone else should read neither, in the list and in the assignment', async () => {
    const names = { reviewer: null, createdBy: null };
    expect(await get(READER)).toMatchObject(names);
    expect((await list({}, READER)).items).toMatchObject([names]);
  });
  when(/^the text of "(.*)" becomes "(.*)"$/, (id: string, text: string) => {
    const one = asset(id);
    one.text = text;
    one.marker += 1;
  });
  when(/^"(.*)" is deleted$/, (id: string) => {
    asset(id).deleted = true;
  });
  then(/^the items should read "(.*)"$/, async (expected: string) => {
    expect((await get()).items.map(({ text, deleted }) => `${text}${deleted ? ' (deleted)' : ''}`).join(', ')).toBe(expected);
  });
  then(/^the item "(.*)" should show its content, the recordings "(.*)" and the checks "(.*)"$/, async (id: string, recordings: string, checks: string) => {
    const item = await service.item(current, id);
    expect(item).toMatchObject({ assetId: id, type: asset(id).type, deleted: false, ...live(id) });
    expect(item.recordings.map(({ soundId }) => soundId)).toEqual(words(recordings));
    expect(namesOf([item])).toBe(checks);
  });
  then(/^the item "(.*)" should be deleted, with no content, no recordings and the checks "(.*)"$/, async (id: string, checks: string) => {
    const item = await service.item(current, id);
    expect(item).toMatchObject({ text: id, deleted: true, gloss: null, imageUrl: null, contentMarker: null, recordings: [] });
    expect(namesOf([item])).toBe(checks);
  });
  when(/^the item "(.*)" is read$/, (id: string) => attempt(() => service.item(current, id)));
};

autoBindSteps([loadFeature(featurePath(__dirname, 'review-assignments.service.feature'))], [steps]);
