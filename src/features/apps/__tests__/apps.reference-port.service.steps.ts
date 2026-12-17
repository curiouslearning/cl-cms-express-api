import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { referenceProjector } from '@/app';

type Ref = { type: string; id: string };

const keys = (list: string): Ref[] =>
  list
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((key) => {
      const [type = '', id = ''] = key.split(':');
      return { type, id };
    });
const keyOf = ({ type, id }: Ref): string => `${type}:${id}`;

const steps: StepDefinitions = ({ when, then }) => {
  let phonicsAsked: Ref[] | undefined;
  let libraryAsked: Ref[] | undefined;
  let answer: Map<string, unknown> | undefined;
  let failure: unknown;

  /** Fake owners: they record what they were asked and answer each reference as not found. */
  const owner =
    (record: (refs: Ref[]) => void) =>
    (_languageCode: string, refs: readonly Ref[]): Promise<Map<string, { problem: 'not-found' }>> => {
      record([...refs]);
      return Promise.resolve(new Map(refs.map((ref) => [keyOf(ref), { problem: 'not-found' as const }])));
    };

  when(/^the port projects the references "(.*)"$/, async (list: string) => {
    phonicsAsked = undefined;
    libraryAsked = undefined;
    answer = undefined;
    failure = undefined;
    const port = referenceProjector(
      owner((refs) => (phonicsAsked = refs)),
      owner((refs) => (libraryAsked = refs)),
    );
    try {
      answer = await port('en', keys(list), '');
    } catch (error: unknown) {
      failure = error;
    }
  });

  then(/^(phonics|the library) should have been asked for "(.*)"$/, (who: string, list: string) => {
    expect((who === 'phonics' ? phonicsAsked : libraryAsked)?.map(keyOf)).toEqual(keys(list).map(keyOf));
  });

  then(/^(phonics|the library) should have been asked for nothing$/, (who: string) => {
    expect(who === 'phonics' ? phonicsAsked : libraryAsked).toBeUndefined();
  });

  then(/^the answer should hold "(.*)"$/, (list: string) => {
    expect([...(answer?.keys() ?? [])].sort()).toEqual(keys(list).map(keyOf).sort());
  });

  then(/^the projection should fail with "(.*)"$/, (message: string) => {
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe(message.replace(/\\"/g, '"'));
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'apps.reference-port.service.feature'))], [steps]);
