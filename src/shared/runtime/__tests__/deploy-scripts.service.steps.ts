import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { bashPath, repoRoot, runBash, type BashResult } from '@test/support/bash';
import { featurePath } from '@test/support/test-app';

const SHA = '0123456789abcdef0123456789abcdef01234567';
const DIGEST = `sha256:${'a'.repeat(64)}`;
const SERVICE_URL = 'https://cl-cms-api-abc123-uc.a.run.app';
const OIDC_TOKEN = 'oidc-token-that-must-never-be-printed';

const contexts: Record<string, Record<string, string>> = {
  test: {
    GOOGLE_PROJECT_ID: 'cl-cms-test',
    GOOGLE_PROJECT_NUMBER: '123456789012',
    GOOGLE_COMPUTE_REGION: 'us-central1',
    OIDC_WIP_ID: 'circleci',
    OIDC_WIP_PROVIDER_ID: 'circleci',
    OIDC_SERVICE_ACCOUNT_EMAIL: 'cl-cms-deployer@cl-cms-test.iam.gserviceaccount.com',
    AR_REPO: 'us-central1-docker.pkg.dev/cl-cms-test/cl-cms',
    CLOUD_RUN_SERVICE: 'cl-cms-api',
    RUNTIME_SERVICE_ACCOUNT: 'cl-cms-api-runtime@cl-cms-test.iam.gserviceaccount.com',
  },
  prod: {
    GOOGLE_PROJECT_ID: 'crparent-cms',
    GOOGLE_PROJECT_NUMBER: '210987654321',
    GOOGLE_COMPUTE_REGION: 'us-central1',
    OIDC_WIP_ID: 'circleci',
    OIDC_WIP_PROVIDER_ID: 'circleci',
    OIDC_SERVICE_ACCOUNT_EMAIL: 'cl-cms-deployer@crparent-cms.iam.gserviceaccount.com',
    AR_REPO: 'us-central1-docker.pkg.dev/crparent-cms/cl-cms',
    SOURCE_AR_REPO: 'us-central1-docker.pkg.dev/cl-cms-test/cl-cms',
    CLOUD_RUN_SERVICE: 'cl-cms-api',
    RUNTIME_SERVICE_ACCOUNT: 'cl-cms-api-runtime@crparent-cms.iam.gserviceaccount.com',
  },
};

/** Stub commands: each appends one line per call to $STUB_LOG and answers what the scripts need. */
const STUBS: Record<string, string> = {
  gcloud: `#!/usr/bin/env bash
printf 'gcloud %s\\n' "$*" >>"$STUB_LOG"
case "$*" in
  *create-cred-config*)
    for a in "$@"; do case $a in --output-file=*) printf '{}' >"\${a#--output-file=}" ;; esac; done ;;
  "auth print-access-token"*) echo fake-access-token ;;
  *"artifacts docker images describe"*) echo "\${STUB_DIGEST-${DIGEST}}" ;;
  *get-iam-policy*) printf '%s\\n' "\${STUB_INVOKERS:-}" ;;
  *"services describe"*status.url*) echo "${SERVICE_URL}" ;;
  *"services describe"*containers*) cat "$STUB_WORKSPACE/image-ref" ;;
  *version*) echo "Google Cloud SDK 0.0.0-stub" ;;
esac
exit 0
`,
  docker: `#!/usr/bin/env bash
printf 'docker %s\\n' "$*" >>"$STUB_LOG"
[[ $1 == login ]] && cat >/dev/null
exit 0
`,
  curl: `#!/usr/bin/env bash
headers='' out='' prev='' signed=no
for a in "$@"; do
  [[ $prev == -o ]] && out=$a
  if [[ $prev == -H && $a == @* ]]; then signed=yes; headers="$headers[header: $(cat "\${a#@}")] "; fi
  prev=$a
done
printf 'curl %s%s\\n' "$headers" "$*" >>"$STUB_LOG"
case "$*" in *iamcredentials*) printf '{\\n  "token": "fake-id-token"\\n}\\n'; exit 0 ;; esac
[[ -n $out && $out != /dev/null ]] && printf '{"status":"ready"}' >"$out"
if [[ $signed == yes ]]; then printf '%s' "\${STUB_SIGNED_STATUS:-200}"; else printf '%s' "\${STUB_ANONYMOUS_STATUS:-403}"; fi
`,
};

const steps: StepDefinitions = ({ given, and, when, then }) => {
  let dir = '';
  let env: Record<string, string> = {};
  let result: BashResult | undefined;
  let scripts: string[] = [];

  const workspace = (): string => path.join(dir, 'workspace');
  const calls = (tool: string): string[] => {
    const log = path.join(dir, 'calls.log');
    if (!existsSync(log)) return [];
    return readFileSync(log, 'utf8')
      .split('\n')
      .filter((line) => line.startsWith(`${tool} `));
  };

  beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'ci-scripts-'));
    const bin = path.join(dir, 'bin');
    mkdirSync(bin);
    mkdirSync(workspace());
    mkdirSync(path.join(dir, 'tmp'));
    for (const [name, body] of Object.entries(STUBS)) writeFileSync(path.join(bin, name), body, { mode: 0o755 });
    env = {
      PATH: `${bin}${path.delimiter}${process.env['PATH'] ?? ''}`,
      STUB_LOG: bashPath(path.join(dir, 'calls.log')),
      STUB_WORKSPACE: bashPath(workspace()),
      TMPDIR: bashPath(path.join(dir, 'tmp')),
      SMOKE_ATTEMPTS: '3',
      SMOKE_DELAY_SECONDS: '0',
      CIRCLE_SHA1: SHA,
      CIRCLE_OIDC_TOKEN: OIDC_TOKEN,
    };
    result = undefined;
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  given(/^the scripts in "(.*)"$/, (folder: string) => {
    scripts = readdirSync(path.join(repoRoot, folder))
      .filter((name) => name.endsWith('.sh'))
      .map((name) => `${folder}/${name}`);
    expect(scripts.length).toBeGreaterThan(0);
  });

  then('each should pass "bash -n"', () => {
    for (const script of scripts) {
      const check = runBash('-n', [script]);
      expect({ script, status: check.status, stderr: check.stderr }).toEqual({ script, status: 0, stderr: '' });
    }
  });

  and('each should run with "set -euo pipefail"', () => {
    for (const script of scripts) {
      expect({ script, text: readFileSync(path.join(repoRoot, script), 'utf8') }).toEqual({
        script,
        text: expect.stringMatching(/^set -euo pipefail$/m) as unknown,
      });
    }
  });

  and('none should enable command tracing', () => {
    for (const script of scripts) {
      const text = readFileSync(path.join(repoRoot, script), 'utf8');
      expect({ script, tracing: /set\s+-[a-wyz]*x|set\s+-o\s+xtrace|bash\s+-x/.test(text) }).toEqual({
        script,
        tracing: false,
      });
    }
  });

  given(/^the (test|prod) context variables$/, (name: string) => {
    Object.assign(env, contexts[name]);
  });

  and(/^no "(.*)"$/, (name: string) => {
    env = Object.fromEntries(Object.entries(env).filter(([key]) => key !== name));
  });

  and('the workspace holds the image by digest', () => {
    writeFileSync(path.join(workspace(), 'image-ref'), `${env['AR_REPO'] ?? ''}/api@${DIGEST}\n`);
  });

  and(/^the workspace holds the image "(.*)"$/, (image: string) => {
    writeFileSync(path.join(workspace(), 'image-ref'), `${image}\n`);
  });

  and('the workspace holds the service URL', () => {
    writeFileSync(path.join(workspace(), 'service-url'), `${SERVICE_URL}\n`);
  });

  and(/^the service's invokers are "(.*)"$/, (members: string) => {
    env['STUB_INVOKERS'] = members;
  });

  and(/^anonymous calls get (\d+)$/, (status: string) => {
    env['STUB_ANONYMOUS_STATUS'] = status;
  });

  and(/^the registry reports the digest "(.*)"$/, (digest: string) => {
    env['STUB_DIGEST'] = digest;
  });

  and('no temporary files should remain', () => {
    expect(readdirSync(path.join(dir, 'tmp'))).toEqual([]);
  });

  and(/^signed-in calls get (\d+)$/, (status: string) => {
    env['STUB_SIGNED_STATUS'] = status;
  });

  when(/^"(.*)" runs$/, (script: string) => {
    result = runBash(`scripts/ci/${script}`, [], env);
  });

  when(/^"(.*)" runs with the workspace$/, (script: string) => {
    result = runBash(`scripts/ci/${script}`, [bashPath(workspace())], env);
  });

  when(
    /^"(.*)" runs for "(.*)" with "(.*)" access and (\d+) instances$/,
    (script: string, target: string, access: string, instances: string) => {
      result = runBash(`scripts/ci/${script}`, [target, access, instances, bashPath(workspace())], env);
    },
  );

  when(/^"(.*)" runs with "(.*)" access$/, (script: string, access: string) => {
    result = runBash(`scripts/ci/${script}`, [access, bashPath(workspace())], env);
  });

  then('it should succeed', () => {
    expect({ status: result?.status, stderr: result?.stderr }).toEqual({ status: 0, stderr: expect.anything() as unknown });
  });

  then(/^it should fail saying "(.*)"$/, (message: string) => {
    expect(result?.status).not.toBe(0);
    expect(result?.stderr).toContain(message);
  });

  and(/^(gcloud|docker|curl) should have been called with "(.*)"$/, (tool: string, text: string) => {
    expect(calls(tool).some((line) => line.includes(text))).toBe(true);
  });

  and(/^(gcloud|docker|curl) should not have been called$/, (tool: string) => {
    expect(calls(tool)).toEqual([]);
  });

  and('the deploy should use', (table: { argument: string }[]) => {
    const deploy = calls('gcloud').find((line) => line.startsWith('gcloud run deploy '));
    const args = (deploy ?? '').split(' ');
    for (const { argument } of table) expect(args).toContain(argument);
  });

  and('the output should not contain the OIDC token', () => {
    const everything = [result?.stdout, result?.stderr, ...calls('gcloud')].join('\n');
    expect(everything).not.toContain(OIDC_TOKEN);
  });

  and(/^curl should have sent "(.*)" to "(.*)"$/, (header: string, url: string) => {
    expect(calls('curl').some((line) => line.includes(`[header: ${header}]`) && line.includes(url))).toBe(true);
  });

  and(/^the workspace "(.*)" should be "(.*)"$/, (file: string, value: string) => {
    expect(readFileSync(path.join(workspace(), file), 'utf8').trim()).toBe(value);
  });

  and(/^the workspace "(.*)" should be the image by digest$/, (file: string) => {
    expect(readFileSync(path.join(workspace(), file), 'utf8').trim()).toBe(`${env['AR_REPO'] ?? ''}/api@${DIGEST}`);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'deploy-scripts.service.feature'))], [steps]);
