import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import {
  createHttpSchemaFetcher,
  schemaUrlOf,
  SchemaFetchError,
  type FetchLike,
  type HttpSchemaFetcherOptions,
} from '../apps.schema-fetcher';

/** What the stubbed server does for one URL. */
type Answer = (init: RequestInit) => Promise<Response>;

const NULL_BODY_STATUSES = new Set([204, 205, 304]);

const steps: StepDefinitions = ({ given, when, then }) => {
  let answers: Map<string, Answer>;
  let requests: { url: string; init: RequestInit }[];
  let fetched: Record<string, unknown> | undefined;
  let failure: unknown;
  let bodyPulls: number;
  let bodyCancelled: boolean;

  beforeEach(() => {
    answers = new Map();
    requests = [];
    fetched = undefined;
    failure = undefined;
    bodyPulls = 0;
    bodyCancelled = false;
  });

  const stubFetch: FetchLike = (url, init) => {
    requests.push({ url, init });
    const answer = answers.get(url);
    if (!answer) return Promise.reject(new Error(`Unexpected request to ${url}`));
    return answer(init);
  };

  const respond = (response: () => Response): Answer => () => Promise.resolve(response());

  /** A body stream that counts reads and notices cancellation. */
  const trackedBody = (chunk: Uint8Array, endless: boolean): ReadableStream<Uint8Array> => {
    let sent = false;
    return new ReadableStream<Uint8Array>({
      pull: (controller) => {
        bodyPulls += 1;
        if (endless || !sent) {
          controller.enqueue(chunk);
          sent = true;
        } else {
          controller.close();
        }
      },
      cancel: () => {
        bodyCancelled = true;
      },
    });
  };

  // The stubbed server ----------------------------------------------------------------------------------------------

  given(/^"([^"]*)" answers (\d+) with the body ?(.*)$/, (url: string, status: string, body: string) => {
    const code = Number(status);
    answers.set(url, respond(() => new Response(NULL_BODY_STATUSES.has(code) ? null : body, { status: code })));
  });

  given(/^"([^"]*)" redirects with (\d+) to "([^"]*)"$/, (url: string, status: string, location: string) => {
    answers.set(url, respond(() => new Response(null, { status: Number(status), headers: { Location: location } })));
  });

  given(/^"([^"]*)" redirects with (\d+) and no Location$/, (url: string, status: string) => {
    answers.set(url, respond(() => new Response(null, { status: Number(status) })));
  });

  given(/^"([^"]*)" answers 200 declaring (\d+) bytes$/, (url: string, size: string) => {
    answers.set(
      url,
      respond(
        () =>
          new Response(trackedBody(new TextEncoder().encode('{}'), false), {
            status: 200,
            headers: { 'Content-Length': size },
          }),
      ),
    );
  });

  given(/^"([^"]*)" answers 200 with an endless body$/, (url: string) => {
    answers.set(url, respond(() => new Response(trackedBody(new Uint8Array(256).fill(32), true), { status: 200 })));
  });

  given(/^"([^"]*)" answers 200 with a JSON object of exactly (\d+) bytes$/, (url: string, size: string) => {
    const shell = '{"pad":""}';
    const text = `{"pad":"${'x'.repeat(Number(size) - shell.length)}"}`;
    answers.set(url, respond(() => new Response(trackedBody(new TextEncoder().encode(text), false), { status: 200 })));
  });

  given(/^"([^"]*)" never answers$/, (url: string) => {
    answers.set(
      url,
      (init) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted', 'AbortError'));
          });
        }),
    );
  });

  given(/^"([^"]*)" fails with a network error "(.*)"$/, (url: string, cause: string) => {
    answers.set(url, () => Promise.reject(new TypeError('fetch failed', { cause: new Error(cause) })));
  });

  given(
    /^"([^"]*)" fails with refused connections to "([^"]*)" and "([^"]*)"$/,
    (url: string, first: string, second: string) => {
      // What Node's fetch throws for `localhost` when both the IPv6 and the IPv4 attempt are refused.
      const attempts = [new Error(`connect ECONNREFUSED ${first}`), new Error(`connect ECONNREFUSED ${second}`)];
      answers.set(url, () => Promise.reject(new TypeError('fetch failed', { cause: new AggregateError(attempts, '') })));
    },
  );

  given(/^"([^"]*)" fails with a cause that only has the code "(.*)"$/, (url: string, code: string) => {
    answers.set(url, () => Promise.reject(new TypeError('fetch failed', { cause: Object.assign(new Error(''), { code }) })));
  });

  // Fetching ---------------------------------------------------------------------------------------------------------

  const fetchWith = async (url: string, options: HttpSchemaFetcherOptions = {}): Promise<void> => {
    try {
      fetched = await createHttpSchemaFetcher({ fetch: stubFetch, ...options })(url);
    } catch (error: unknown) {
      failure = error;
    }
  };

  when(/^I fetch the schema from "([^"]*)"$/, (url: string) => fetchWith(url));

  when(/^I fetch the schema from "([^"]*)" with a cap of (\d+) bytes$/, (url: string, cap: string) =>
    fetchWith(url, { maxBytes: Number(cap) }),
  );

  when(/^I fetch the schema from "([^"]*)" with a (\d+) ms deadline$/, (url: string, ms: string) =>
    fetchWith(url, { timeoutMs: Number(ms) }),
  );

  // Outcomes ---------------------------------------------------------------------------------------------------------

  then(/^the schema URL of "([^"]*)" should be "([^"]*)"$/, (appUrl: string, schemaUrl: string) => {
    expect(schemaUrlOf(appUrl)).toBe(schemaUrl);
  });

  then(/^the fetched schema should be (.+)$/, (json: string) => {
    expect(failure).toBeUndefined();
    expect(fetched).toEqual(JSON.parse(json));
  });

  then(/^the fetched schema should have the key "(.*)"$/, (key: string) => {
    expect(failure).toBeUndefined();
    expect(Object.keys(fetched ?? {})).toEqual([key]);
  });

  then(/^the fetch should fail with "(.*)"$/, (reason: string) => {
    expect(failure).toBeInstanceOf(SchemaFetchError);
    expect((failure as SchemaFetchError).reason).toContain(reason);
  });

  then(/^the failure reason should not contain "(.*)"$/, (text: string) => {
    expect(failure).toBeInstanceOf(SchemaFetchError);
    expect((failure as SchemaFetchError).reason).not.toContain(text);
    expect((failure as SchemaFetchError).message).not.toContain(text);
  });

  then(/^(\d+) requests? should have been made$/, (count: string) => {
    expect(requests).toHaveLength(Number(count));
  });

  then(/^the requested URLs should be "(.*)"$/, (urls: string) => {
    expect(requests.map((r) => r.url)).toEqual(urls.split(', '));
  });

  then('every request should be a credential-free GET asking for JSON, following no redirect by itself', () => {
    expect(requests.length).toBeGreaterThan(0);
    for (const { init } of requests) {
      expect(init).toMatchObject({ method: 'GET', redirect: 'manual', credentials: 'omit' });
      expect(init.signal).toBeInstanceOf(AbortSignal);
      // Only Accept: no cookie, no authorization, nothing from the caller.
      expect(Object.fromEntries(new Headers(init.headers).entries())).toEqual({ accept: 'application/json' });
    }
  });

  then('the body should not have been read', () => {
    expect(bodyPulls).toBeLessThanOrEqual(1);
    expect(bodyCancelled).toBe(true);
  });

  then('the endless body should have been cancelled', () => {
    expect(bodyCancelled).toBe(true);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'apps.schema-fetcher.service.feature'))], [steps]);
