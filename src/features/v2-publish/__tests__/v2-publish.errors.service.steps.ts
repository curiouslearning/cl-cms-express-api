import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { createV2Validator, type V2Validator } from '@/features/v2-format';
import { featurePath } from '@test/support/test-app';
import { V2GenerateError } from '../v2-publish.errors';
import { generateV2Files } from '../v2-publish.generate';
import type { V2Files, V2Snapshot } from '../v2-publish.types';
import { DEFAULT_PUBLISHED_AT, app, appList, language } from './v2-publish.fixtures';

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let input: V2Snapshot;
  let before: V2Snapshot;
  let files: V2Files | undefined;
  let failure: unknown;

  const reset = (value: V2Snapshot): void => {
    input = value;
    files = undefined;
    failure = undefined;
  };
  const run = (validator?: V2Validator): void => {
    before = structuredClone(input);
    try {
      files = validator === undefined ? generateV2Files(input) : generateV2Files(input, validator);
    } catch (error) {
      failure = error;
    }
  };
  const error = (): V2GenerateError => {
    expect(files).toBeUndefined();
    expect(failure).toBeInstanceOf(V2GenerateError);
    return failure as V2GenerateError;
  };

  given(/^a snapshot with the active language "(.*)" and one visible app$/, (code: string) => {
    reset({
      revision: 1,
      publishedAt: DEFAULT_PUBLISHED_AT,
      languages: [{ language: language({ code, status: 'active' }), apps: appList(code, [app({ lang: 'es', engine: 'ftm' })]) }],
    });
  });

  given(
    /^a snapshot with no publishable language, the revision (\d+) and the publish time "(.*)"$/,
    (revision: string, publishedAt: string) => {
      reset({
        revision: Number(revision),
        publishedAt,
        languages: [{ language: language({ code: 'fr', status: 'draft' }), apps: appList('fr', [app({ lang: 'fr', engine: 'ftm' })]) }],
      });
    },
  );

  and(/^the language "(.*)" is listed again as a draft$/, (code: string) => {
    input = {
      ...input,
      languages: [...input.languages, { language: language({ code, status: 'draft' }), apps: appList(code, []) }],
    };
  });

  and(/^the app list of "(.*)" says it is for "(.*)"$/, (code: string, other: string) => {
    input = {
      ...input,
      languages: input.languages.map((item) =>
        item.language.code === code ? { ...item, apps: { ...item.apps, langCode: other } } : item,
      ),
    };
  });

  and(/^the revision is (\d+)$/, (revision: string) => {
    input = { ...input, revision: Number(revision) };
  });

  and(/^the language "(.*)" has an empty native name and its app an empty title$/, (code: string) => {
    input = {
      ...input,
      languages: input.languages.map((item) =>
        item.language.code === code
          ? {
              language: { ...item.language, displayNameNative: '' },
              apps: { ...item.apps, apps: item.apps.apps.map((candidate) => ({ ...candidate, title: '' })) },
            }
          : item,
      ),
    };
  });

  when('the v2 files are generated', () => {
    run();
  });

  when('the v2 files are generated with a validator that refuses every index', () => {
    const real = createV2Validator();
    run({ ...real, index: () => ({ valid: false, issues: [{ path: '/fake', message: 'refused by the fake' }] }) });
  });

  then(/^it should fail for the file "(.*)" at "(.*?)"(?: naming "(.*)")?$/, (file: string, path: string, named?: string) => {
    const thrown = error();
    expect(thrown.file).toBe(file);
    expect(thrown.issues.map((issue) => issue.path)).toContain(path);
    if (named !== undefined) expect(thrown.message).toContain(`"${named}"`);
  });

  and(/^the error should also name "(.*)"$/, (named: string) => {
    expect(error().message).toContain(`"${named}"`);
  });

  then(/^the error should be a "(.*)" whose message is "Invalid v2 file <file>: " followed by every issue$/, (name: string) => {
    const thrown = error();
    expect(thrown.name).toBe(name);
    expect(thrown.issues.length).toBeGreaterThan(1);
    expect(thrown.message).toBe(
      `Invalid v2 file ${thrown.file}: ${thrown.issues.map((issue) => `${issue.path} ${issue.message}`).join('; ')}`,
    );
  });

  then('the snapshot should be unchanged', () => {
    expect(input).toEqual(before);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'v2-publish.errors.service.feature'))], [steps]);
