import { randomUUID } from 'node:crypto';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { CurrentUser } from '@/shared/auth/auth';
import type { AppError } from '@/shared/http/errors';
import { captureError, expectErrorNamed } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import type { Definition } from '../apps.definition';
import type { ProjectedReference } from '../apps.references';
import type { AppsRepository } from '../apps.repository';
import { createMockAppsRepository } from '../apps.repository.mock';
import { createSchemaVersionsService } from '../apps.schema-versions.service';
import { createAppsService, type AppsService, type ReferenceMatch } from '../apps.service';
import type { AppContent, LanguageVersionResult } from '../apps.types';
import type { CreateLanguageVersionInput } from '../apps.validation';

const ADMIN = 'admin@curiouslearning.org';
const EDITOR = 'editor@curiouslearning.org';
const BASE = 'https://api.example.org';
const NOW = new Date('2026-12-22T09:00:00.000Z');
const LANGUAGES = new Set(['en', 'fr']);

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
      { key: 'words', node: { type: 'array', items: { type: 'reference', to: ['word'] } } },
    ],
  },
  definitions: {},
} as unknown as Definition;

/** The fake library: "<lang>:<text>" → id, and back. French has no "sun". */
const ITEMS = ['en:a', 'en:cat', 'en:dog', 'en:sun', 'en:bat', 'fr:a', 'fr:cat', 'fr:dog', 'fr:bat', 'fr:bat-2'];

const steps: StepDefinitions = ({ given, when, then }) => {
  let repository: AppsRepository;
  let service: AppsService;
  let appId: string;
  let ids: Map<string, string>;
  let names: Map<string, string>;
  let answer: LanguageVersionResult | undefined;
  let thrown: unknown;
  let englishBefore: AppContent;
  let namedDraft: string | undefined;
  const contentIds = new Map<string, string>();

  const idOf = (item: string): string => {
    const id = ids.get(item);
    if (id === undefined) throw new Error(`No library item "${item}"`);
    return id;
  };
  const languageOf = (id: string): string | undefined => names.get(id)?.split(':')[0];
  const wordsOf = (lang: string, list: string) => list.split(', ').map((w) => ({ type: 'word', id: idOf(`${lang}:${w}`) }));
  const documentOf = (title: string, letter: string, words: string): Record<string, unknown> => ({
    title,
    letter: { type: 'grapheme', id: idOf(`en:${letter}`) },
    words: wordsOf('en', words),
  });
  /** A document of the app by name and language, a proposed one included. */
  const findContent = async (name: string, lang: string): Promise<string | undefined> =>
    (await service.listContents(appId, lang, BASE, { proposed: true })).find((c) => c.name === name)?.id;
  const contentOf = async (name: string, lang: string): Promise<string> => {
    const id = (await findContent(name, lang)) ?? contentIds.get(`${lang}:${name}`);
    if (id === undefined) throw new Error(`No document "${name}" in "${lang}"`);
    contentIds.set(`${lang}:${name}`, id);
    return id;
  };
  const result = (): LanguageVersionResult => {
    expect(thrown).toBeUndefined();
    if (!answer) throw new Error('No answer');
    return answer;
  };
  const stored = (): AppContent => {
    const { content } = result();
    if (!content) throw new Error('The answer has no content');
    return content;
  };
  const create = async (by: typeof SESSION, source: string, input: CreateLanguageVersionInput): Promise<void> => {
    answer = undefined;
    thrown = await captureError(async () => {
      answer = await service.createLanguageVersion(appId, source, input, by, BASE);
    });
  };

  beforeEach(() => {
    ids = new Map(ITEMS.map((item) => [item, randomUUID()]));
    names = new Map([...ids].map(([item, id]) => [id, item]));
    const languageExists = (code: string): Promise<boolean> => Promise.resolve(LANGUAGES.has(code));
    repository = createMockAppsRepository(
      { apps: [], contents: [], schemaVersions: [], activations: [], contentVersions: [], references: [] },
      { languageExists },
    );
    const projectReferences = (lang: string, refs: readonly { type: string; id: string }[]): Promise<Map<string, ProjectedReference>> =>
      Promise.resolve(
        new Map(
          refs.map((r): [string, ProjectedReference] => {
            const own = languageOf(r.id);
            const answer: ProjectedReference =
              own === lang ? { projection: { id: r.id, text: names.get(r.id) } } : { problem: own === undefined ? 'not-found' : 'wrong-language' };
            return [`${r.type}:${r.id}`, answer];
          }),
        ),
      );
    /** By text; a text the target also has with "-2" needs a choice between the two. */
    const matchReferences = (
      from: string,
      to: string,
      refs: readonly { type: string; id: string }[],
      choices: ReadonlyMap<string, string>,
    ): Promise<Map<string, ReferenceMatch>> =>
      Promise.resolve(
        new Map(
          refs.map((r): [string, ReferenceMatch] => {
            const key = `${r.type}:${r.id}`;
            const item = names.get(r.id);
            const text = item?.startsWith(`${from}:`) ? item.slice(from.length + 1) : undefined;
            const chosen = choices.get(key);
            if (chosen !== undefined) return [key, { id: chosen, label: text ?? null, targetLabel: names.get(chosen)?.split(':')[1] ?? null, chosen: true }];
            const target = text === undefined ? undefined : ids.get(`${to}:${text}`);
            const other = text === undefined ? undefined : ids.get(`${to}:${text}-2`);
            if (text !== undefined && target && other) {
              return [key, { choose: true, label: text, candidates: [{ id: target, label: text }, { id: other, label: `${text}-2` }] }];
            }
            return [key, target && text !== undefined ? { id: target, label: text, targetLabel: text, chosen: false } : { missing: true, label: text ?? null }];
          }),
        ),
      );
    const fetchSchema = (): Promise<Record<string, unknown>> => Promise.reject(new Error('no schema is fetched here'));
    service = createAppsService({
      repository,
      versions: createSchemaVersionsService({ repository, fetchSchema, now: () => NOW }),
      fetchSchema,
      languageExists,
      engineExists: () => Promise.resolve(false),
      projectReferences,
      matchReferences,
      now: () => NOW,
      generateId: randomUUID,
    });
    answer = undefined;
    thrown = undefined;
    contentIds.clear();
  });

  given(/^the app "([^"]*)" with the English document "([^"]*)" using the letter "([^"]*)" and the words "([^"]*)"$/, async (name: string, doc: string, letter: string, words: string) => {
    appId = (await service.createApp({ name, url: 'https://garden.example.org/', definition }, ADMIN)).id;
    await service.createContent(appId, { name: doc, langCode: 'en', data: documentOf('Live', letter, words) }, SESSION, BASE);
    englishBefore = await service.getContent(appId, await contentOf(doc, 'en'), BASE);
  });

  given(/^the English document "([^"]*)" now uses the words "([^"]*)"$/, async (doc: string, words: string) => {
    await service.updateContent(appId, await contentOf(doc, 'en'), { data: documentOf('Live', 'a', words) }, SESSION, BASE);
  });

  given(/^the English document "([^"]*)" titled "([^"]*)"$/, async (doc: string, title: string) => {
    await service.createContent(appId, { name: doc, langCode: 'en', data: { title } }, SESSION, BASE);
  });

  given(/^the French document "([^"]*)" titled "([^"]*)"$/, async (doc: string, title: string) => {
    await service.createContent(appId, { name: doc, langCode: 'fr', data: { title } }, SESSION, BASE);
  });

  given(/^a token leaves a draft of the French "([^"]*)" titled "([^"]*)"$/, async (doc: string, title: string) => {
    await service.updateContent(appId, await contentOf(doc, 'fr'), { data: { title } }, TOKEN, BASE);
  });

  given(/^a token proposes the French document "([^"]*)" titled "([^"]*)"$/, async (doc: string, title: string) => {
    await service.createContent(appId, { name: doc, langCode: 'fr', data: { title } }, TOKEN, BASE);
  });

  when(
    /^(an editor with a session|a token) creates the "([^"]*)" version of "([^"]*)"(?: named "([^"]*)")?( as a dry run)?(?: choosing "([^"]*)" for the word "([^"]*)")?$/,
    async (who: string, langCode: string, source: string, name?: string, dry?: string, chosen?: string, word?: string) => {
      let sourceId: string;
      if (source === 'an unversioned') {
        const at = new Date('2026-10-01T00:00:00.000Z');
        sourceId = randomUUID();
        const row = { id: sourceId, appId, name: 'Old', langCode: 'en', schemaVersion: '1.0.0', data: { title: 'Stored' } };
        await repository.insertContent({ ...row, createdAt: at, updatedAt: at, createdBy: ADMIN, updatedBy: ADMIN, syncedAt: null });
      } else if (source === 'a proposed') {
        sourceId = (await service.createContent(appId, { name: 'Idea', langCode: 'en', data: { title: 'Idea' } }, TOKEN, BASE)).id;
      } else {
        sourceId = await contentOf(source, 'en');
      }
      const input: CreateLanguageVersionInput = { langCode, dryRun: dry !== undefined };
      if (name !== undefined) input.name = name;
      if (chosen !== undefined && word !== undefined) input.choices = [{ type: 'word', sourceId: idOf(`en:${word}`), targetId: idOf(chosen) }];
      await create(who === 'a token' ? TOKEN : SESSION, sourceId, input);
    },
  );

  then(/^the answer should count (\d+) references, (\d+) filled and (none|\d+) missing, (ready|not ready)$/, (refs: string, filled: string, missing: string, ready: string) => {
    const r = result();
    expect([r.references, r.filled, r.missing.length, r.ready]).toEqual([Number(refs), Number(filled), missing === 'none' ? 0 : Number(missing), ready === 'ready']);
  });

  then(/^the answer's content should be a proposed document "([^"]*)" in "([^"]*)"$/, (name: string, lang: string) => {
    const content = stored();
    expect([content.name, content.langCode, content.proposed, content.publicStatus]).toEqual([name, lang, true, 'missing-version']);
  });

  then(/^the answer's content should be the French document "([^"]*)", not proposed$/, async (name: string) => {
    const content = stored();
    expect([content.id, content.langCode, content.proposed]).toEqual([await contentOf(name, 'fr'), 'fr', false]);
  });

  then(/^its version should be a "([^"]*)" draft with the source "([^"]*)", created by "([^"]*)"$/, (status: string, source: string, by: string) => {
    const { version } = stored();
    expect([version?.draftStatus, version?.source, version?.createdBy, version?.live, version?.served]).toEqual([status, source, by, false, false]);
  });

  then(/^its document should have the title "([^"]*)", the letter "([^"]*)" and the words "([^"]*)"$/, (title: string, letter: string, words: string) => {
    expect(stored().data).toEqual({
      title,
      letter: { type: 'grapheme', id: idOf(letter) },
      words: words.split(', ').map((w) => ({ type: 'word', id: idOf(w) })),
    });
  });

  then(/^its document should have the title "([^"]*)"$/, (title: string) => {
    expect(stored().data).toEqual({ title });
  });

  then(/^the public document of the "([^"]*)" "([^"]*)" should fail with the code "([^"]*)"$/, async (lang: string, name: string, code: string) => {
    const id = await contentOf(name, lang);
    expect(((await captureError(() => service.publicDocument(id))) as AppError).code).toBe(code);
  });

  then(/^the public document of the "([^"]*)" "([^"]*)" should have the title "([^"]*)"$/, async (lang: string, name: string, title: string) => {
    expect((await service.publicDocument(await contentOf(name, lang))).document).toMatchObject({ title });
  });

  then(/^the English "([^"]*)" should be unchanged$/, async (name: string) => {
    expect(await service.getContent(appId, await contentOf(name, 'en'), BASE)).toEqual(englishBefore);
  });

  then(/^the versions of the French "([^"]*)" should be "(.*)"$/, async (name: string, expected: string) => {
    const versions = await service.listContentVersions(appId, await contentOf(name, 'fr'));
    expect(versions.map((v) => (v.draftStatus === null ? (v.live ? 'live' : 'superseded') : `${v.draftStatus} draft`))).toEqual(expected.split(', '));
  });

  then(/^the missing references should be "(.*)"$/, (expected: string) => {
    const missing = result().missing.map((m) => {
      expect(m.sourceId).toBe(idOf(`en:${m.label ?? ''}`));
      return `${m.path} ${m.type} ${m.label ?? ''}`;
    });
    expect(missing).toEqual(expected.split(', '));
  });

  then(/^the filled references should be "(.*)"$/, (expected: string) => {
    const filled = result().matched.map((m) => {
      expect([m.sourceId, m.targetId]).toEqual([idOf(`en:${m.label ?? ''}`), idOf(`fr:${m.targetLabel ?? ''}`)]);
      return `${m.path} ${m.type} ${m.label ?? ''} → ${m.targetLabel ?? ''}${m.chosen ? ' (chosen)' : ''}`;
    });
    expect(filled).toEqual(expected.split(', '));
  });

  then(/^the references needing a choice should be "(.*)"$/, (expected: string) => {
    const needs = result().needsChoice.map((c) => `${c.path} ${c.type} ${c.label} among ${c.candidates.map((x) => names.get(x.id) ?? '').join(', ')}`);
    expect(needs).toEqual([expected]);
  });

  then(/^the missing count per kind should be (.*)$/, (expected: string) => {
    const counts: Record<string, number> = {};
    for (const pair of expected.split(', ')) {
      const [kind = '', n = ''] = pair.split(' ');
      counts[kind] = Number(n);
    }
    expect(result().missingByType).toEqual(counts);
  });

  then('the answer should name no pending draft and supersede none', () => {
    expect([result().pendingDraft, result().supersededDraftId]).toEqual([null, null]);
  });

  then(/^the answer's pending draft should be the French "([^"]*)"'s, written by "([^"]*)" with the source "([^"]*)"$/, async (name: string, by: string, source: string) => {
    const [draft] = (await service.listContents(appId, 'fr', BASE, { proposed: true })).find((c) => c.name === name)?.drafts ?? [];
    expect(result().pendingDraft).toEqual({ id: draft?.id, createdBy: by, createdAt: draft?.createdAt, source });
    namedDraft = draft?.id;
  });

  then(/^the answer's content should list its pending draft with the source "([^"]*)"$/, (source: string) => {
    expect(stored().drafts.map((d) => [d.id, d.source])).toEqual([[stored().version?.id, source]]);
  });

  then('the answer should supersede no draft', () => {
    expect(result().supersededDraftId).toBeNull();
  });

  then('the answer should supersede the pending draft it named before', () => {
    expect(namedDraft).toBeDefined();
    expect(result().supersededDraftId).toBe(namedDraft);
  });

  then('the answer should have no content', () => {
    expect(result().content).toBeNull();
  });

  then(/^the app should have no "([^"]*)" document, proposed or not$/, async (lang: string) => {
    expect(await service.listContents(appId, lang, BASE, { proposed: true })).toEqual([]);
  });

  then(/^it should fail with the code "([^"]*)"$/, (code: string) => {
    expect((thrown as AppError).code).toBe(code);
  });

  then('it should fail as invalid', () => {
    expectErrorNamed(thrown, 'ValidationError');
  });

  then('it should fail as not found', () => {
    expectErrorNamed(thrown, 'NotFoundError');
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'apps.language-version.service.feature'))], [steps]);
