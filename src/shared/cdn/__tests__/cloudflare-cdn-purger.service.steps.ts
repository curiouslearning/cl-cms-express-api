import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import type { CdnPurger } from '../cdn-purger';
import { createCdnPurger, type CloudflarePurgeSettings } from '../cloudflare-cdn-purger';

const TOKEN = 'test-purge-token-not-real';
const SETTINGS = { zoneId: 'zone123', token: TOKEN, publicBaseUrl: 'https://content.example.org/' };

interface Call {
  url: string;
  init: RequestInit;
  files: string[];
}

type Answer = (call: number, signal: AbortSignal | null | undefined) => Promise<Response>;

const ok: Answer = () => Promise.resolve(new Response('{"success":true,"errors":[]}', { status: 200 }));

const steps: StepDefinitions = ({ given, when, then }) => {
  let calls: Call[];
  let answer: Answer;
  let settings: CloudflarePurgeSettings;
  let timeoutMs: number | undefined;
  let paths: string[];
  let failure: Error | undefined;
  let warnings: { msg: string; fields: unknown }[];
  let purger: CdnPurger | undefined;

  const reset = (next: CloudflarePurgeSettings): void => {
    calls = [];
    answer = ok;
    settings = next;
    timeoutMs = undefined;
    failure = undefined;
    warnings = [];
    purger = undefined;
  };

  const fakeFetch = ((url: string, init: RequestInit) => {
    calls.push({ url, init, files: (JSON.parse(init.body as string) as { files: string[] }).files });
    return answer(calls.length, init.signal);
  }) as typeof fetch;

  const purge = async (files: string[]): Promise<void> => {
    paths = files;
    // Built once, as at start-up, however often it purges.
    purger ??= createCdnPurger(settings, {
      fetch: fakeFetch,
      logger: { warn: (msg, fields) => warnings.push({ msg, fields }) },
      ...(timeoutMs === undefined ? {} : { timeoutMs }),
    });
    try {
      await purger.purge(files);
    } catch (error: unknown) {
      failure = error as Error;
    }
  };

  given(/^a purger without the setting "(.*)"$/, (setting: keyof CloudflarePurgeSettings) => {
    reset({ ...SETTINGS, [setting]: undefined });
  });

  given('a purger with neither Cloudflare setting', () => {
    reset({ ...SETTINGS, zoneId: undefined, token: undefined });
  });

  then(/^one warning should say that the purge is off because "(.*)" is not set$/, (name: string) => {
    expect(warnings).toEqual([{ msg: 'the CDN purge is off: a Cloudflare setting is missing', fields: { missing: name } }]);
  });

  then('no warning should contain the token', () => {
    expect(JSON.stringify(warnings)).not.toContain(TOKEN);
  });

  then('there should be no warning', () => {
    expect(warnings).toEqual([]);
  });

  given('a configured purger', () => {
    reset(SETTINGS);
  });

  given(/^a configured purger with a (\d+) ms limit$/, (ms: string) => {
    reset(SETTINGS);
    timeoutMs = Number(ms);
  });

  given(/^Cloudflare answers request (\d+) with the status (\d+) and the error (\d+)$/, (request: string, status: string, code: string) => {
    // Cloudflare's own message is never repeated, so it may say anything.
    const body = JSON.stringify({ success: false, errors: [{ code: Number(code), message: `bad token ${TOKEN}` }] });
    answer = (call, signal) =>
      call === Number(request) ? Promise.resolve(new Response(body, { status: Number(status) })) : ok(call, signal);
  });

  given(/^Cloudflare answers request (\d+) with the status (\d+) and the body '(.*)'$/, (_request: string, status: string, body: string) => {
    answer = () => Promise.resolve(new Response(body, { status: Number(status) }));
  });

  given('Cloudflare does not answer', () => {
    answer = (_call, signal) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => {
          reject(new Error('aborted'));
        });
      });
  });

  given('the HTTP function fails with a message naming the token', () => {
    answer = () => Promise.reject(new TypeError(`invalid header value: Bearer ${TOKEN}`));
  });

  when(/^it purges (\d+) files$/, async (count: string) => {
    await purge(Array.from({ length: Number(count) }, (_, i) => `static/v2/languages/l${String(i)}.json`));
  });

  when('it purges the files:', async (rows: { path: string }[]) => {
    await purge(rows.map((row) => row.path));
  });

  then('the purge should succeed', () => {
    expect(failure).toBeUndefined();
  });

  then(/^the purge should fail with "(.*)"$/, (message: string) => {
    expect(failure?.message).toBe(message);
  });

  then('Cloudflare should not have been called', () => {
    expect(calls).toEqual([]);
  });

  then(/^Cloudflare should have been called (\d+) times$/, (count: string) => {
    expect(calls).toHaveLength(Number(count));
  });

  then('Cloudflare should have been asked once, with the token, to purge:', (rows: { url: string }[]) => {
    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call?.url).toBe('https://api.cloudflare.com/client/v4/zones/zone123/purge_cache');
    expect(call?.init).toMatchObject({
      method: 'POST',
      redirect: 'error',
      headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
    });
    expect(call?.files).toEqual(rows.map((row) => row.url));
  });

  then(/^the requests should have carried "(.*)" URLs, each file once and in order$/, (sizes: string) => {
    expect(calls.map((call) => call.files.length)).toEqual(sizes.split(',').map(Number));
    expect(calls.flatMap((call) => call.files)).toEqual(paths.map((path) => `${SETTINGS.publicBaseUrl}${path}`));
  });

  then('the failure should not contain the token', () => {
    expect(`${failure?.message ?? ''}${failure?.stack ?? ''}`).not.toContain(TOKEN);
    expect(failure?.cause).toBeUndefined();
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'cloudflare-cdn-purger.service.feature'))], [steps]);
