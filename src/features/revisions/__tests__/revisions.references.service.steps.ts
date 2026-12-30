import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createRevisionPackReferences, type RevisionPackReferences } from '../revisions.references';
import type { RevisionRecord } from '../revisions.repository';
import { createMockRevisionsRepository } from '../revisions.repository.mock';
import type { RevisionFile, RevisionState } from '../revisions.types';

/** `en: a b; es: c` → one language file per language, one app per language holding the packs. */
const filesOf = (packs: string): RevisionFile[] | null =>
  packs.trim() === ''
    ? null
    : packs.split(';').map((part) => {
        const [lang = '', ids = ''] = part.split(':').map((piece) => piece.trim());
        return {
          path: `static/v2/languages/${lang}.json`,
          json: { schemaVersion: 2, langCode: lang, apps: [{ id: `x::${lang}`, packs: ids.split(' ').map((id) => ({ kind: 'lang', id })) }] },
        };
      });

const steps: StepDefinitions = ({ given, then }) => {
  let rows: RevisionRecord[] = [];
  let answer: RevisionPackReferences | undefined;
  let clock = new Date('2026-11-25T09:05:00.000Z');

  const references = async (): Promise<RevisionPackReferences> => {
    answer ??= await createRevisionPackReferences(createMockRevisionsRepository(rows), () => clock)();
    return answer;
  };

  given('the revisions:', (table: Record<string, string>[]) => {
    answer = undefined;
    rows = table.map((row) => ({
      number: Number(row['number']),
      state: row['state'] as RevisionState,
      startedBy: 'editor@curiouslearning.org',
      bucket: 'memory',
      startedAt: new Date('2026-11-25T09:00:00.000Z'),
      finishedAt: null,
      files: filesOf(row['packs'] ?? ''),
      summary: null,
      warnings: [],
      error: null,
      rollbackOf: null,
      manifests: null,
      provenance: null,
    }));
  });

  given(/^revision (\d+) also recorded an index that names the pack "(.*)"$/, (number: string, id: string) => {
    const row = rows.find((candidate) => candidate.number === Number(number));
    row?.files?.push({ path: 'static/v2/index.json', json: { apps: [{ packs: [{ id }] }] } });
  });

  given(/^the clock reads (\S+)$/, (time: string) => {
    clock = new Date(`2026-11-25T${time}:00.000Z`);
    answer = undefined;
  });

  then(/^(a|no) publish should be reported as running$/, async (which: string) => {
    expect((await references()).publishRunning).toBe(which === 'a');
  });

  then('there should be no live revision number', async () => {
    expect((await references()).liveRevision).toBeNull();
  });

  then(/^the live revision number should be (\d+)$/, async (number: string) => {
    expect((await references()).liveRevision).toBe(Number(number));
  });

  then(/^the (live|recent) revisions? should use (no pack|"(.*)")$/, async (which: string, none: string, ids: string | undefined) => {
    const used = (await references())[which === 'live' ? 'live' : 'recent'];
    expect([...used].sort()).toEqual(none === 'no pack' ? [] : (ids ?? '').split(', '));
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'revisions.references.service.feature'))], [steps]);
