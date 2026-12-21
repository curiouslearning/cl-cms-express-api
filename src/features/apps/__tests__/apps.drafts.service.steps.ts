import { randomUUID } from 'node:crypto';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { CurrentUser } from '@/shared/auth/auth';
import { AppError } from '@/shared/http/errors';
import { captureError, expectErrorNamed } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import type { Definition } from '../apps.definition';
import type { ProjectedReference } from '../apps.references';
import type { AppsRepository } from '../apps.repository';
import { createMockAppsRepository } from '../apps.repository.mock';
import { createSchemaVersionsService } from '../apps.schema-versions.service';
import { createAppsService, type AppsService } from '../apps.service';
import type { AppContent, ContentVersionSummary } from '../apps.types';

const ADMIN = 'admin@curiouslearning.org';
const EDITOR = 'editor@curiouslearning.org';
const BASE = 'https://api.example.org';
const NOW = new Date('2026-12-21T09:00:00.000Z');

/** The two callers (Git Issue #120): a signed-in editor, and an AI client with a token of the same editor. */
const SESSION: Pick<CurrentUser, 'email' | 'credential'> = { email: EDITOR, credential: 'session' };
const TOKEN: Pick<CurrentUser, 'email' | 'credential'> = { email: EDITOR, credential: 'bearer' };

const definition: Definition = {
  format: 'cms-definition/1',
  schemaVersion: '1.0.0',
  root: {
    type: 'object',
    fields: [
      { key: 'title', required: true, node: { type: 'string' } },
      { key: 'letter', node: { type: 'reference', to: ['grapheme'] } },
    ],
  },
  definitions: {},
} as unknown as Definition;

const steps: StepDefinitions = ({ given, when, then }) => {
  let repository: AppsRepository;
  let service: AppsService;
  let appId: string;
  /** Grapheme ids the fake library still has, by letter. */
  let letters: Map<string, string>;
  let answer: unknown;
  let thrown: unknown;

  const content = (): AppContent => answer as AppContent;
  /** A document's id by name, a proposed document's included (Git Issue #120). */
  /** Ids seen, so a document no longer listed (discarded or deleted) can still be asked for. */
  const seen = new Map<string, string>();
  const idOf = async (name: string): Promise<string> => {
    const found = (await service.listContents(appId, undefined, BASE, { proposed: true })).find((c) => c.name === name);
    if (found) seen.set(name, found.id);
    const id = found?.id ?? seen.get(name);
    if (id === undefined) throw new Error(`No document "${name}"`);
    return id;
  };
  const versionsOf = async (name: string): Promise<ContentVersionSummary[]> => service.listContentVersions(appId, await idOf(name));
  const draftOf = async (name: string, status: string): Promise<ContentVersionSummary> => {
    const found = (await versionsOf(name)).find((v) => v.draftStatus === status);
    if (!found) throw new Error(`No ${status} draft of "${name}"`);
    return found;
  };
  const attempt = async (fn: () => Promise<unknown>): Promise<void> => {
    thrown = await captureError(async () => {
      answer = await fn();
    });
  };

  beforeEach(() => {
    repository = createMockAppsRepository(
      { apps: [], contents: [], schemaVersions: [], activations: [], contentVersions: [], references: [] },
      { languageExists: () => Promise.resolve(true) },
    );
    letters = new Map([['a', randomUUID()]]);
    const projectReferences = (_lang: string, refs: readonly { type: string; id: string }[]): Promise<Map<string, ProjectedReference>> =>
      Promise.resolve(
        new Map(
          refs.map((r): [string, ProjectedReference] => [
            `${r.type}:${r.id}`,
            [...letters.values()].includes(r.id) ? { projection: { id: r.id, text: 'a' } } : { problem: 'not-found' },
          ]),
        ),
      );
    const fetchSchema = (): Promise<Record<string, unknown>> => Promise.reject(new Error('no schema is fetched here'));
    service = createAppsService({
      repository,
      versions: createSchemaVersionsService({ repository, fetchSchema, now: () => NOW }),
      fetchSchema,
      languageExists: () => Promise.resolve(true),
      engineExists: () => Promise.resolve(false),
      projectReferences,
      now: () => NOW,
      generateId: randomUUID,
    });
    answer = undefined;
    thrown = undefined;
    seen.clear();
  });

  given(/^the app "([^"]*)" with the document "([^"]*)" titled "([^"]*)"$/, async (name: string, document: string, title: string) => {
    appId = (await service.createApp({ name, url: 'https://garden.example.org/', definition }, ADMIN)).id;
    await service.createContent(appId, { name: document, langCode: 'en', data: { title } }, SESSION, BASE);
  });

  given(/^the unversioned document "([^"]*)" titled "([^"]*)"$/, async (name: string, title: string) => {
    // A content row with no version: stored before versioning, served as legacy (contract §8.3.2).
    const at = new Date('2026-10-01T00:00:00.000Z');
    const row = { id: randomUUID(), appId, name, langCode: 'en', schemaVersion: '1.0.0', data: { title } };
    const stored = await repository.insertContent({ ...row, createdAt: at, updatedAt: at, createdBy: ADMIN, updatedBy: ADMIN, syncedAt: null });
    if (typeof stored !== 'object') throw new Error(`The unversioned document was not stored: ${stored}`);
  });

  given(/^the previous release edited "([^"]*)" to the title "([^"]*)"$/, async (name: string, title: string) => {
    // The previous release writes the row and leaves syncedAt as it was, so the edit is detectable (contract §8.3.4).
    const id = await idOf(name);
    const row = await repository.findContent(id);
    if (!row) throw new Error(`No content row for "${name}"`);
    // This release last wrote it an hour before the test clock, the previous release an hour after it.
    const synced = new Date(NOW.getTime() - 3_600_000);
    const later = new Date(NOW.getTime() + 3_600_000);
    await repository.updateContent(id, { data: { title }, updatedAt: later, updatedBy: ADMIN, syncedAt: synced });
  });

  // Writes ----------------------------------------------------------------------------------------------------------

  given(/^a token changes "([^"]*)" to the title "([^"]*)"$/, async (name: string, title: string) => {
    answer = await service.updateContent(appId, await idOf(name), { data: { title } }, TOKEN, BASE);
  });

  given(/^a token changes "([^"]*)" to the title "([^"]*)" and the letter "([^"]*)"$/, async (name: string, title: string, letter: string) => {
    const data = { title, letter: { type: 'grapheme', id: letters.get(letter) } };
    answer = await service.updateContent(appId, await idOf(name), { data }, TOKEN, BASE);
  });

  given(/^the letter "([^"]*)" is deleted$/, (letter: string) => {
    letters.delete(letter);
  });

  when(/^an editor with a session changes "([^"]*)" to the title "([^"]*)"$/, async (name: string, title: string) => {
    answer = await service.updateContent(appId, await idOf(name), { data: { title } }, SESSION, BASE);
  });

  when(/^a token changes "([^"]*)" to a document without a title$/, async (name: string) => {
    const id = await idOf(name);
    await attempt(() => service.updateContent(appId, id, { data: {} }, TOKEN, BASE));
  });

  given(/^a token creates the document "([^"]*)" titled "([^"]*)"$/, async (name: string, title: string) => {
    await attempt(() => service.createContent(appId, { name, langCode: 'en', data: { title } }, TOKEN, BASE));
  });

  when(/^a token re-resolves "([^"]*)"$/, async (name: string) => {
    answer = await service.resolveContent(appId, await idOf(name), {}, TOKEN, BASE);
  });

  when(/^a token renames "([^"]*)" to "([^"]*)"$/, async (name: string, to: string) => {
    answer = await service.updateContent(appId, await idOf(name), { name: to }, TOKEN, BASE);
  });

  when(/^a token moves "([^"]*)" to "([^"]*)"$/, async (name: string, langCode: string) => {
    const id = await idOf(name);
    await attempt(() => service.updateContent(appId, id, { langCode }, TOKEN, BASE));
  });

  when(/^a token deletes "([^"]*)"$/, async (name: string) => {
    const id = await idOf(name);
    await attempt(() => service.deleteContent(appId, id, TOKEN));
  });

  when('a token writes data to a document of a legacy app', async () => {
    const legacyId = randomUUID();
    const schema = { 'x-schema-version': '0.9.0', type: 'object' };
    await repository.insertApp({
      id: legacyId,
      name: 'Legacy',
      url: 'https://legacy.example.org/',
      schema,
      schemaVersion: '0.9.0',
      schemaFetchedAt: null,
      activeSchemaId: null,
      engineSlug: null,
      createdAt: NOW,
      updatedAt: NOW,
      createdBy: ADMIN,
    });
    const contentId = randomUUID();
    await repository.insertContent({
      id: contentId,
      appId: legacyId,
      name: 'Old',
      langCode: 'en',
      schemaVersion: '0.9.0',
      data: {},
      createdAt: NOW,
      updatedAt: NOW,
      createdBy: ADMIN,
      updatedBy: ADMIN,
      syncedAt: null,
    });
    await attempt(() => service.updateContent(legacyId, contentId, { data: { title: 'x' } }, TOKEN, BASE));
  });

  // Reviews -----------------------------------------------------------------------------------------------------------

  when(/^an editor accepts the (pending|discarded) draft of "([^"]*)"$/, async (status: string, name: string) => {
    const id = await idOf(name);
    const draft = await draftOf(name, status);
    await attempt(() => service.acceptDraft(appId, id, draft.id, EDITOR, BASE));
  });

  when(/^an editor accepts the live version of "([^"]*)"$/, async (name: string) => {
    const id = await idOf(name);
    const live = (await versionsOf(name)).find((v) => v.live);
    await attempt(() => service.acceptDraft(appId, id, live?.id ?? '', EDITOR, BASE));
  });

  given(/^an editor discards the (pending|discarded) draft of "([^"]*)"$/, async (status: string, name: string) => {
    const id = await idOf(name);
    const draft = await draftOf(name, status);
    await attempt(() => service.discardDraft(appId, id, draft.id, EDITOR));
  });

  // Outcomes ----------------------------------------------------------------------------------------------------------

  then(/^the answer's version should be a "([^"]*)" draft, not live and not served$/, (status: string) => {
    const { version } = content();
    expect([version?.draftStatus, version?.live, version?.served]).toEqual([status, false, false]);
  });

  then('the answer\'s version should be live and served', () => {
    expect(thrown).toBeUndefined();
    const { version } = content();
    expect([version?.draftStatus, version?.live, version?.served]).toEqual([null, true, true]);
  });

  then(/^the answer's version should have the source "([^"]*)"$/, (source: string) => {
    expect(content().version?.source).toBe(source);
  });

  then(/^the answer's version should have the source "([^"]*)", based on the draft$/, async (source: string) => {
    const accepted = (await versionsOf(content().name)).find((v) => v.draftStatus === 'accepted');
    expect([content().version?.source, content().version?.basedOnVersionId]).toEqual([source, accepted?.id]);
  });

  then(/^the answer should show the title "([^"]*)"$/, (title: string) => {
    expect(content().data).toEqual({ title });
  });

  then(/^the answer should be a "([^"]*)" draft$/, (status: string) => {
    expect(thrown).toBeUndefined();
    expect((answer as ContentVersionSummary).draftStatus).toBe(status);
  });

  then(/^the document "([^"]*)" should list (\d+) pending drafts?(?:, for revision (\d+))?$/, async (name: string, n: string, revision?: string) => {
    const shown = await service.getContent(appId, await idOf(name), BASE);
    expect(shown.drafts.map((d) => d.schemaRevision)).toEqual(revision === undefined ? [] : [Number(revision)]);
    expect(shown.drafts).toHaveLength(Number(n));
  });

  then(/^the public document of "([^"]*)" should have the title "([^"]*)"$/, async (name: string, title: string) => {
    expect((await service.publicDocument(await idOf(name))).document).toMatchObject({ title });
  });

  then(/^the public document of "([^"]*)" should fail with the code "([^"]*)"$/, async (name: string, code: string) => {
    const error = await captureError(async () => service.publicDocument(await idOf(name)));
    expect((error as AppError).code).toBe(code);
  });

  then(/^the document "([^"]*)" should have the public status "([^"]*)"$/, async (name: string, status: string) => {
    expect((await service.getContent(appId, await idOf(name), BASE)).publicStatus).toBe(status);
  });

  then(/^the live version of "([^"]*)" should have the title "([^"]*)"$/, async (name: string, title: string) => {
    const live = (await versionsOf(name)).find((v) => v.live);
    expect((await service.getContentVersion(appId, await idOf(name), live?.id ?? '')).data).toEqual({ title });
  });

  then(/^the versions of "([^"]*)" should be "(.*)"$/, async (name: string, expected: string) => {
    const labels = (await versionsOf(name)).map((v) => (v.draftStatus === null ? (v.live ? 'live' : 'superseded') : `${v.draftStatus} draft`));
    expect(labels).toEqual(expected === '' ? [] : expected.split(', '));
  });

  then(/^the document "([^"]*)" should show the previous release's edit$/, async (name: string) => {
    expect((await service.getContent(appId, await idOf(name), BASE)).previousReleaseEdit).toBe(true);
  });

  then(/^the draft of "([^"]*)" should be "([^"]*)" by the editor$/, async (name: string, status: string) => {
    const draft = await draftOf(name, status);
    expect([draft.reviewedBy, draft.reviewedAt]).toEqual([EDITOR, NOW.toISOString()]);
  });

  then(/^the document "([^"]*)" should exist$/, async (name: string) => {
    expect(await idOf(name)).toEqual(expect.any(String));
  });

  then(/^the document "([^"]*)" should not exist$/, async (name: string) => {
    expect(thrown).toBeUndefined();
    expect((await service.listContents(appId, undefined, BASE, { proposed: true })).some((c) => c.name === name)).toBe(false);
  });

  then(/^the document "([^"]*)" read for its draft should show the title "([^"]*)"$/, async (name: string, title: string) => {
    const shown = await service.getContent(appId, await idOf(name), BASE, undefined, { draft: true });
    expect([shown.data, shown.version?.draftStatus]).toEqual([{ title }, 'pending']);
  });

  then(/^the document "([^"]*)" should show the title "([^"]*)"$/, async (name: string, title: string) => {
    expect((await service.getContent(appId, await idOf(name), BASE)).data).toEqual({ title });
  });

  when(/^the document "([^"]*)" is read for a draft of revision (\d+) after it is discarded$/, async (name: string, revision: string) => {
    const id = await idOf(name);
    await service.discardDraft(appId, id, (await draftOf(name, 'pending')).id, EDITOR);
    await attempt(() => service.getContent(appId, id, BASE, Number(revision), { draft: true }));
  });

  then(/^the answer should be a proposed document with the public status "([^"]*)"$/, (status: string) => {
    expect(thrown).toBeUndefined();
    expect([content().proposed, content().publicStatus, content().versions]).toEqual([true, status, []]);
  });

  then(/^the contents of the app( with the proposed documents)? should be "(.*)"$/, async (proposed: string | undefined, expected: string) => {
    const listed = await service.listContents(appId, undefined, BASE, { proposed: proposed !== undefined });
    expect(listed.map((c) => (c.proposed ? `${c.name} (proposed)` : c.name))).toEqual(expected.split(', '));
  });

  then(/^the app should count (\d+) contents?$/, async (n: string) => {
    expect((await service.getApp(appId)).contentCount).toBe(Number(n));
  });

  then('the active schema version should have no blocking content', async () => {
    const active = (await repository.findApp(appId))?.activeSchemaId ?? '';
    expect(await repository.readiness(appId, active)).toEqual([]);
  });

  when(/^the document "([^"]*)" is read without asking for its draft$/, async (name: string) => {
    const id = await idOf(name);
    await attempt(() => service.getContent(appId, id, BASE));
  });

  then(/^the public document of "([^"]*)" should fail as not found$/, async (name: string) => {
    const id = await idOf(name);
    expectErrorNamed(await captureError(() => service.publicDocument(id)), 'NotFoundError');
  });

  then('it should fail as forbidden', () => {
    expectErrorNamed(thrown, 'ForbiddenError');
  });

  then('it should fail as a conflict', () => {
    expectErrorNamed(thrown, 'ConflictError');
  });

  then('it should fail as not found', () => {
    expectErrorNamed(thrown, 'NotFoundError');
  });

  then(/^it should fail with the code "(.*)"$/, (code: string) => {
    expect(thrown).toBeInstanceOf(AppError);
    expect((thrown as AppError).code).toBe(code);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'apps.drafts.service.feature'))], [steps]);
