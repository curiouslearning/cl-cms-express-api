import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { NotFoundError } from '@/shared/http/errors';
import { featurePath } from '@test/support/test-app';
import { replacedIn, sliceOf, type DocumentSlice } from '../mcp/apps.slice';

/** Gherkin step text keeps `\"`; the messages it is compared with have plain quotes. */
const unescape = (text: string): string => text.replaceAll('\\"', '"');

const steps: StepDefinitions = ({ given, when, then }) => {
  let document: unknown;
  let slice: DocumentSlice | undefined;
  let refused: unknown;

  given(/^the document (\{.*\})$/, (json: string) => {
    document = JSON.parse(json);
  });

  given(/^a document whose "(.*)" is an array of (\d+) numbers$/, (key: string, count: string) => {
    document = { [key]: Array.from({ length: Number(count) }, (_, i) => i) };
  });

  given(/^a document whose "(.*)" is an object of (\d+) keys$/, (key: string, count: string) => {
    document = { [key]: Object.fromEntries(Array.from({ length: Number(count) }, (_, i) => [`w${String(i)}`, i])) };
  });

  when(/^I slice "(.*)" with a limit of (\d+) bytes$/, (path: string, limit: string) => {
    slice = undefined;
    refused = undefined;
    try {
      slice = sliceOf(document, path, Number(limit));
    } catch (error: unknown) {
      refused = error;
    }
  });

  when(/^I slice "(.*)" with a limit of (\d+) bytes for "(.*)"$/, (path: string, limit: string, tool: string) => {
    slice = sliceOf(document, path, Number(limit), tool);
  });

  let replaced: Record<string, unknown> | undefined;
  when(/^I replace "(.*)" with (.*)$/, (path: string, json: string) => {
    replaced = undefined;
    refused = undefined;
    try {
      replaced = replacedIn(document as Record<string, unknown>, path, JSON.parse(json));
    } catch (error: unknown) {
      refused = error;
    }
  });

  then(/^the replaced document is (\{.*\})$/, (json: string) => {
    expect(replaced).toEqual(JSON.parse(json));
  });

  then(/^the slice is whole with the data (.*), the type "(.*)" and (\d+) bytes$/, (json: string, type: string, bytes: string) => {
    expect(slice).toMatchObject({ truncated: false, data: JSON.parse(json) as unknown, type, bytes: Number(bytes) });
    expect(slice).not.toHaveProperty('outline');
    expect(slice).not.toHaveProperty('hint');
  });

  then(/^the slice is truncated with (\d+) children$/, (count: string) => {
    expect(slice?.truncated).toBe(true);
    expect(slice).not.toHaveProperty('data');
    expect(slice?.count).toBe(Number(count));
  });

  then(/^the outline is (\[.*\])$/, (json: string) => {
    expect(slice?.outline).toEqual(JSON.parse(json));
  });

  then(/^the outline has (\d+) entries, the last one "(.*)"$/, (count: string, path: string) => {
    expect(slice?.outline).toHaveLength(Number(count));
    expect(slice?.outline?.at(-1)?.path).toBe(path);
  });

  then(/^the hint includes "(.*)"$/, (text: string) => {
    expect(slice?.hint).toContain(unescape(text));
  });

  then(/^the slice is refused as not found with a message that includes "(.*)"$/, (text: string) => {
    expect(refused).toBeInstanceOf(NotFoundError);
    expect((refused as NotFoundError).message).toContain(unescape(text));
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'apps.slice.service.feature'))], [steps]);
