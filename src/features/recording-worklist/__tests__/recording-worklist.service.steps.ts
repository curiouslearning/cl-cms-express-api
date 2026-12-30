import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { LanguageApp, LanguageAppList } from '@/features/language-apps';
import type { DetailedAppCheck } from '@/features/language-assets';
import type { AssetToRecord } from '@/features/library';
import { AppError } from '@/shared/http/errors';
import { captureError } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import { createRecordingWorklistService } from '../recording-worklist.service';
import type { RecordingWorklist, WorklistItem } from '../recording-worklist.types';
import { worklistQuerySchema } from '../recording-worklist.validation';

type RuleCheck = DetailedAppCheck['rules'][number];
type Row = Record<string, string>;

const listOf = (text: string): string[] => (text === '' ? [] : text.split(', '));
const keyOf = (id: string): string => `en.key.${id}`;

const steps: StepDefinitions = ({ given, when, then }) => {
  let toRecord: AssetToRecord[] = [];
  let apps: LanguageApp[] = [];
  let rules = new Map<string, RuleCheck[]>();
  let failures = new Map<string, string>();
  let opened: unknown[] = [];
  let checkedWith: unknown[] = [];
  let worklist: RecordingWorklist;
  let thrown: unknown;

  const addRule = (app: string, rule: Partial<RuleCheck>): void => {
    const base: RuleCheck = { key: 'k', label: 'k', assetType: 'word', needed: 0, matching: 0, passing: 0, short: 0, status: 'blocking', note: null, failing: [], allMustPass: false, filter: {}, validations: [] };
    rules.set(app, [...(rules.get(app) ?? []), { ...base, ...rule }]);
  };
  const failing = (key: string, type: RuleCheck['failing'][number]['failed'][number]['type']): RuleCheck['failing'][number] => ({
    key,
    text: key,
    failed: [{ type, severity: 'blocking', measured: null }],
  });

  const service = createRecordingWorklistService({
    languageExists: (code) => Promise.resolve(code === 'en'),
    apps: { build: (langCode) => Promise.resolve<LanguageAppList>({ langCode, apps, visibleCount: 0 }) },
    library: {
      open: () => {
        const library = { toRecord: () => Promise.resolve(toRecord) };
        opened.push(library);
        return Promise.resolve(library);
      },
    },
    checkMany: (list, _code, library) => {
      checkedWith.push(library);
      return Promise.resolve(
        list.map(({ appId, appKey, engineSlug, bookSlug, title }): DetailedAppCheck => {
          const message = failures.get(appKey) ?? null;
          const own = rules.get(appKey) ?? [];
          return { appId, engine: engineSlug, book: bookSlug, title, status: message !== null ? 'check-failed' : own.length > 0 ? 'blocking' : 'complete', message, rules: own };
        }),
      );
    },
  });

  const read = async (code: string, query: unknown = {}): Promise<void> => {
    thrown = await captureError(async () => {
      worklist = await service.get(code, worklistQuerySchema.parse(query));
    });
  };
  const itemOf = (id: string): WorklistItem | undefined => worklist.items.find((item) => item.id === id);

  given('the items to record of English:', (rows: Row[]) => {
    rules = new Map();
    failures = new Map();
    opened = [];
    checkedWith = [];
    toRecord = rows.map((row): AssetToRecord => ({
      id: row['id'] ?? '',
      key: keyOf(row['id'] ?? ''),
      type: row['type'] as AssetToRecord['type'],
      text: row['text'] ?? '',
      gloss: null,
      pronunciation: null,
      pendingDraft: row['type'] === 'grapheme' ? null : row['draft'] === 'yes',
      sounds:
        row['type'] === 'grapheme'
          ? (row['sounds'] ?? '').split(' ').map((sound) => {
              const [id = '', phoneme = '', draft] = sound.split(':');
              return { id, phoneme: { id: phoneme, label: phoneme, ipa: null }, phonemeKey: keyOf(phoneme), pendingDraft: draft === 'draft' };
            })
          : null,
    }));
  });
  given('the games of English:', (rows: Row[]) => {
    apps = rows.map((row) => {
      const appKey = row['app'] ?? '';
      const [engineSlug = '', bookSlug = null] = appKey.split(':');
      return { appKey, appId: `${appKey}::en`, engineSlug, bookSlug, title: `Title of ${appKey}`, state: row['state'], visible: row['visible'] === 'yes' } as LanguageApp;
    });
  });
  given('English has nothing to record and no game', () => {
    toRecord = [];
    apps = [];
  });
  given(/^"([^"]*)" needs the recordings of "([^"]*)"$/, (app: string, ids: string) => {
    addRule(app, { short: listOf(ids).length, failing: listOf(ids).map((id) => failing(keyOf(id), 'audioRequired')) });
  });
  given(/^"([^"]*)" has enough recorded items without "([^"]*)"$/, (app: string, id: string) => {
    addRule(app, { needed: 2, matching: 3, passing: 2, short: 0, status: 'warnings', failing: [failing(keyOf(id), 'audioRequired')] });
  });
  given(/^"([^"]*)" needs the recordings of the phoneme "([^"]*)"$/, (app: string, phoneme: string) => {
    addRule(app, { assetType: 'phoneme', short: 1, failing: [failing(keyOf(phoneme), 'audioRequired')] });
  });
  given(/^"([^"]*)" is too long for "([^"]*)"$/, (id: string, app: string) => {
    addRule(app, { short: 1, failing: [failing(keyOf(id), 'maxTextLength')] });
  });
  given(/^"([^"]*)" has no recording and is (too long|a little too long|not split into stones) for "([^"]*)"$/, (id: string, other: string, app: string) => {
    const { key, text, failed } = failing(keyOf(id), other === 'not split into stones' ? 'maxStones' : 'maxTextLength');
    const both = [...failing(keyOf(id), 'audioRequired').failed, ...failed.map((failure) => ({ ...failure, severity: other === 'a little too long' ? ('warning' as const) : failure.severity }))];
    addRule(app, { short: 1, failing: [{ key, text, failed: both }] });
  });
  given(/^"([^"]*)" has no recording, which "([^"]*)" only warns about$/, (id: string, app: string) => {
    const { key, text, failed } = failing(keyOf(id), 'audioRequired');
    addRule(app, { short: 1, failing: [{ key, text, failed: failed.map((failure) => ({ ...failure, severity: 'warning' })) }] });
  });
  given(/^"([^"]*)" asks for (\d+) words and the library has (\d+)$/, (app: string, needed: string, matching: string) => {
    addRule(app, { needed: Number(needed), matching: Number(matching), short: Number(needed) });
  });
  given('the games ask for, with so many in the library:', (rows: Row[]) => {
    const filters: Record<string, RuleCheck['filter']> = { 'used none': { usedBy: 'none' }, 'used any': { usedBy: 'any' }, 'used app': { usedBy: '40000000-0000-4000-8000-000000000001' } };
    for (const row of rows) {
      const [needed, matching] = [Number(row['needed']), Number(row['matching'])];
      const [max, warns] = (row['longest text'] ?? '').split(' (');
      const severity = warns === undefined ? 'blocking' : 'warning';
      const tag = /^tag "(.+)"$/.exec(row['counts'] ?? '')?.[1];
      addRule(row['app'] ?? '', {
        assetType: row['type'] as RuleCheck['assetType'],
        needed,
        matching,
        short: needed,
        filter: tag === undefined ? (filters[row['counts'] ?? ''] ?? {}) : { tag },
        validations: max ? [{ type: 'maxTextLength', severity, max: Number(max) }] : [],
        allMustPass: row['every item must pass'] === 'yes',
        failing: Array.from({ length: Number(row['too long'] ?? 0) }, (_, i) => ({ key: keyOf(`long${String(i)}`), text: 'too long', failed: [{ type: 'maxTextLength', severity, measured: null }] })),
      });
    }
  });
  given(/^the check of "([^"]*)" cannot run because "([^"]*)"$/, (app: string, message: string) => {
    failures.set(app, message);
  });

  when('the worklist is read', () => read('en'));
  when(/^the worklist is read with (\{.*\})$/, (query: string) => read('en', JSON.parse(query)));
  when(/^the worklist of "([^"]*)" is read$/, (code: string) => read(code));

  then(/^the items should be "([^"]*)"$/, (ids: string) => {
    expect(thrown).toBeUndefined();
    expect(worklist.items.map((item) => item.id)).toEqual(listOf(ids));
  });
  then(/^the item "([^"]*)" should have the sounds "([^"]*)"$/, (id: string, sounds: string) => {
    expect(itemOf(id)?.sounds?.map((sound) => `${sound.id} ${sound.phoneme.label}${sound.pendingDraft ? ' (draft waiting)' : ''}`)).toEqual(listOf(sounds));
  });
  then(/^the item "([^"]*)" should have no sounds and (a|no) recording waiting for review$/, (id: string, waiting: string) => {
    expect(itemOf(id)).toMatchObject({ sounds: null, pendingDraft: waiting === 'a' });
  });
  then(/^the item "([^"]*)" should be needed by "([^"]*)"$/, (id: string, appIds: string) => {
    expect(itemOf(id)?.neededBy).toEqual(listOf(appIds).map((appId) => ({ appId, title: `Title of ${appId.split('::')[0] ?? ''}` })));
  });
  then('the games should be:', (rows: Row[]) => {
    expect(
      worklist.games.map((game) => ({ app: game.appId, status: game.status, message: game.message ?? '', short: String(game.short), toRecord: String(game.toRecord), notInLibrary: String(game.notInLibrary) })),
    ).toEqual(rows);
  });
  then('what is to be created should be:', (rows: Row[]) => {
    expect(
      worklist.toCreate.map((line) => ({
        type: line.type,
        upTo: String(line.upTo),
        tag: line.tag ?? '',
        'longest text': line.maxTextLength === null ? '' : String(line.maxTextLength),
        'needed by': line.neededBy.map((game) => game.appId).join(', '),
      })),
    ).toEqual(rows);
  });
  then(/^the kinds to be created should be "([^"]*)"$/, (types: string) => {
    expect(worklist.toCreate.map((line) => line.type)).toEqual(listOf(types));
  });
  then(/^the total should be (\d+)$/, (total: string) => {
    expect(worklist.total).toBe(Number(total));
  });
  then(/^the counts should be (\d+) letters, (\d+) syllable, (\d+) words and (\d+) sentence$/, (...counts: string[]) => {
    const [grapheme, syllable, word, sentence] = counts.slice(0, 4).map(Number);
    expect(worklist.counts).toEqual({ grapheme, syllable, word, sentence });
  });
  then('the library should have been opened once and handed to the checks', () => {
    expect(opened).toHaveLength(1);
    expect(checkedWith).toEqual(opened);
    expect(checkedWith[0]).toBe(opened[0]);
  });
  then(/^it should fail with "([^"]*)" mentioning "([^"]*)"$/, (code: string, text: string) => {
    expect(thrown).toBeInstanceOf(AppError);
    expect((thrown as AppError).code).toBe(code);
    expect((thrown as AppError).message).toContain(text);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'recording-worklist.service.feature'))], [steps]);
