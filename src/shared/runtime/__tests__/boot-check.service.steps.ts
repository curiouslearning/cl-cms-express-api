import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { bashPath, runBash, type BashResult } from '@test/support/bash';
import { featurePath } from '@test/support/test-app';

/**
 * Stub commands: each appends lines to $STUB_LOG. The stub server (`node`) marks itself up with `$STUB_LOG.up` once
 * it can take a signal, and `curl` answers `000` (connection refused) until then, as a real server that is still
 * starting would.
 */
const STUBS: Record<string, string> = {
  npm: `#!/usr/bin/env bash
printf 'npm %s\\n' "$*" >>"$STUB_LOG"
if [[ \${STUB_BUILD:-ok} == fail ]]; then echo 'error during build' >&2; exit 2; fi
exit 0
`,
  node: `#!/usr/bin/env bash
printf 'node %s\\n' "$*" >>"$STUB_LOG"
for name in DATA_SOURCE NODE_ENV ALLOW_MOCK_AUTH MCP_ENABLED PORT; do
  printf 'node-env %s=%s\\n' "$name" "\${!name-}" >>"$STUB_LOG"
done
if [[ -n \${STUB_SERVER_EXIT_MESSAGE:-} ]]; then echo "$STUB_SERVER_EXIT_MESSAGE" >&2; exit 1; fi
if [[ -n \${STUB_IGNORE_TERM:-} ]]; then
  trap 'printf "node-signal TERM\\n" >>"$STUB_LOG"' TERM
else
  trap 'rm -f "$STUB_LOG.up"; printf "node-signal TERM\\n" >>"$STUB_LOG"; exit "\${STUB_STOP_CODE:-0}"' TERM
fi
echo "$$" >"$STUB_LOG.pid"
touch "$STUB_LOG.up"
while :; do
  if [[ -f $STUB_LOG.exit ]]; then rm -f "$STUB_LOG.up"; exit 0; fi
  sleep 0.05
done
`,
  curl: `#!/usr/bin/env bash
url=\${!#}
printf 'curl %s\\n' "$url" >>"$STUB_LOG"
count=$(( $(cat "$STUB_LOG.count" 2>/dev/null || echo 0) + 1 ))
echo "$count" >"$STUB_LOG.count"
if [[ ! -f $STUB_LOG.up ]] || (( count <= \${STUB_SILENT_FIRST:-0} )); then printf '000'; exit 7; fi
case $url in
  */health/ready) printf '%s' "\${STUB_READY:-200}" ;;
  *) printf '%s' "\${STUB_LIVE:-200}" ;;
esac
# The server exits by itself once it has answered this path; wait (bounded) until it is gone.
if [[ -n \${STUB_EXIT_AFTER:-} && $url == *"$STUB_EXIT_AFTER" ]]; then
  touch "$STUB_LOG.exit"
  for _ in $(seq 100); do kill -0 "$(cat "$STUB_LOG.pid")" 2>/dev/null || break; sleep 0.02; done
fi
`,
};

const steps: StepDefinitions = ({ given, and, when, then }) => {
  let dir = '';
  let env: Record<string, string> = {};
  let result: BashResult | undefined;

  const log = (): string[] => {
    const file = path.join(dir, 'calls.log');
    return existsSync(file) ? readFileSync(file, 'utf8').split('\n') : [];
  };
  const calls = (tool: string): string[] => log().filter((line) => line.startsWith(`${tool} `));

  beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'boot-check-'));
    const bin = path.join(dir, 'bin');
    mkdirSync(bin);
    mkdirSync(path.join(dir, 'tmp'));
    for (const [name, body] of Object.entries(STUBS)) writeFileSync(path.join(bin, name), body, { mode: 0o755 });
    env = {
      PATH: `${bin}${path.delimiter}${process.env['PATH'] ?? ''}`,
      STUB_LOG: bashPath(path.join(dir, 'calls.log')),
      TMPDIR: bashPath(path.join(dir, 'tmp')),
    };
    result = undefined;
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  given(/^"([^"]*)" is "([^"]*)"$/, (name: string, value: string) => {
    env[name] = value;
  });

  given(/^"([^"]*)" answers (\d+)$/, (healthPath: string, status: string) => {
    env[healthPath === '/health/ready' ? 'STUB_READY' : 'STUB_LIVE'] = status;
  });

  given(/^the server answers nothing to the first (\d+) requests$/, (count: string) => {
    env['STUB_SILENT_FIRST'] = count;
  });

  given(/^the server exits at start-up saying "(.*)"$/, (message: string) => {
    env['STUB_SERVER_EXIT_MESSAGE'] = message;
  });

  given('the build fails', () => {
    env['STUB_BUILD'] = 'fail';
  });

  given(/^the server exits with 0 after answering "([^"]*)"$/, (healthPath: string) => {
    env['STUB_EXIT_AFTER'] = healthPath;
  });

  given('the server ignores SIGTERM', () => {
    env['STUB_IGNORE_TERM'] = '1';
  });

  given(/^the server exits with (\d+) on SIGTERM$/, (code: string) => {
    env['STUB_STOP_CODE'] = code;
  });

  when('the boot check runs', () => {
    result = runBash('scripts/ci/boot-check.sh', [], env);
  });

  then('it should succeed', () => {
    expect({ status: result?.status, stderr: result?.stderr }).toEqual({ status: 0, stderr: expect.anything() as unknown });
  });

  then('it should fail', () => {
    expect(result?.status).not.toBe(0);
  });

  then(/^it should fail saying "(.*)"$/, (message: string) => {
    expect(result?.status).not.toBe(0);
    expect(result?.stderr).toContain(message);
  });

  and(/^the error output should include "(.*)"$/, (text: string) => {
    expect(result?.stderr).toContain(text);
  });

  and(/^the output should say "(.*)"$/, (text: string) => {
    expect(result?.stdout).toContain(text);
  });

  and(/^(npm|node) should have been called with "([^"]*)"$/, (tool: string, text: string) => {
    expect(calls(tool).some((line) => line.includes(text))).toBe(true);
  });

  and(/^(npm|node) should not have been called$/, (tool: string) => {
    expect(calls(tool)).toEqual([]);
  });

  and('the server should have run with', (table: { variable: string; value: string }[]) => {
    const seen = calls('node-env');
    for (const row of table) expect(seen).toContain(`node-env ${row.variable}=${row.value}`);
  });

  and(/^curl should have asked for "([^"]*)" before "([^"]*)"$/, (first: string, second: string) => {
    const urls = calls('curl');
    const a = urls.findIndex((line) => line.includes(first));
    const b = urls.findIndex((line) => line.includes(second));
    expect({ first: a >= 0, second: b >= 0, inOrder: a < b }).toEqual({ first: true, second: true, inOrder: true });
  });

  and(/^curl should have asked for "([^"]*)" at least (\d+) times$/, (url: string, times: string) => {
    expect(calls('curl').filter((line) => line.includes(url)).length).toBeGreaterThanOrEqual(Number(times));
  });

  and('the server should have been stopped with SIGTERM', () => {
    expect(calls('node-signal')).toEqual(['node-signal TERM']);
  });

  and('no temporary files should remain', () => {
    expect(readdirSync(path.join(dir, 'tmp'))).toEqual([]);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'boot-check.service.feature'))], [steps]);
