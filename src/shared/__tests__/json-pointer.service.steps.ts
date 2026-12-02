import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { childPointer, getAt, isJsonPointer, JsonPointerError, parsePointer, replaceAt } from '../json-pointer';

const steps: StepDefinitions = ({ given, when, then }) => {
  let document: unknown;
  let original: string;
  let replaced: unknown;
  let refused: unknown;

  /** Runs a read or a replace, keeping its result or what it threw. */
  const attempt = (run: () => unknown): void => {
    replaced = undefined;
    refused = undefined;
    try {
      replaced = run();
    } catch (error: unknown) {
      refused = error;
    }
  };

  given(/^the document (\{.*\})$/, (json: string) => {
    document = JSON.parse(json);
    original = json;
    replaced = undefined;
    refused = undefined;
  });

  given(/^the document parsed from the text (\{.*\})$/, (json: string) => {
    document = JSON.parse(json);
    original = json;
  });

  then(/^the value at "(.*)" is (.*)$/, (pointer: string, json: string) => {
    expect(getAt(document, pointer)).toEqual(JSON.parse(json));
  });

  then(/^the pointer "(.*)" has the segments (.*)$/, (pointer: string, json: string) => {
    expect(parsePointer(pointer)).toEqual(JSON.parse(json));
  });

  then(/^the child of "(.*)" named (.*) is "(.*)"$/, (base: string, json: string, pointer: string) => {
    expect(childPointer(base, JSON.parse(json) as string | number)).toBe(pointer);
    // The pointer it builds reads the value back.
    expect(getAt(document, pointer)).toBeDefined();
  });

  when(/^I read the value at "(.*)"$/, (pointer: string) => {
    attempt(() => getAt(document, pointer));
  });

  when(/^I replace the value at "(.*)" with (.*)$/, (pointer: string, json: string) => {
    attempt(() => replaceAt(document, pointer, JSON.parse(json)));
  });

  then(/^it is refused as "(missing|malformed)" with a message that includes "(.*)"$/, (problem: string, text: string) => {
    expect(refused).toBeInstanceOf(JsonPointerError);
    const error = refused as JsonPointerError;
    expect(error.problem).toBe(problem);
    expect(error.message).toContain(text);
  });

  then(/^"(.*)" is not a JSON pointer$/, (pointer: string) => {
    expect(isJsonPointer(pointer)).toBe(false);
  });

  then(/^the new document is (\{.*\})$/, (json: string) => {
    expect(refused).toBeUndefined();
    expect(replaced).toEqual(JSON.parse(json));
  });

  then('the original document is unchanged', () => {
    expect(document).toEqual(JSON.parse(original));
  });

  then(/^the new document shares the untouched value at "(.*)" with the original$/, (pointer: string) => {
    expect(getAt(replaced, pointer)).toBe(getAt(document, pointer));
  });

  then(/^the value at "(.*)" of the new document is (.*)$/, (pointer: string, json: string) => {
    expect(refused).toBeUndefined();
    expect(getAt(replaced, pointer)).toEqual(JSON.parse(json));
    expect(document).toEqual(JSON.parse(original));
  });

  then(/^the new document's own key "(.*)" is (.*)$/, (key: string, json: string) => {
    expect(refused).toBeUndefined();
    const copy = replaced as Record<string, unknown>;
    expect(Object.hasOwn(copy, key)).toBe(true);
    expect(Object.getOwnPropertyDescriptor(copy, key)?.value).toEqual(JSON.parse(json));
    expect(Object.getPrototypeOf(copy)).toBe(Object.prototype);
  });

  then('plain objects are not polluted', () => {
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'json-pointer.service.feature'))], [steps]);
