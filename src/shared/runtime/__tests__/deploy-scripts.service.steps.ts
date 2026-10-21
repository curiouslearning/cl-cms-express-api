import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { bashPath, repoRoot, runBash, type BashResult } from '@test/support/bash';
import { featurePath } from '@test/support/test-app';

const SHA = '0123456789abcdef0123456789abcdef01234567';
const DIGEST = `sha256:${'a'.repeat(64)}`;
const SERVICE_URL = 'https://cl-cms-api-abc123-uc.a.run.app';
const REVISION = 'cl-cms-api-00042-abc';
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
  "auth print-access-token"*) [[ \${STUB_ACCESS_TOKEN_FAILS:-no} == yes ]] && exit 1; echo fake-access-token ;;
  *"artifacts docker images describe"*) echo "\${STUB_DIGEST-${DIGEST}}" ;;
  *get-iam-policy*) printf '%s\\n' "\${STUB_INVOKERS:-}" ;;
  *"services list"*) [[ \${STUB_SERVICE_EXISTS:-yes} == yes ]] && echo cl-cms-api ;;
  *"services describe"*status.url*) echo "${SERVICE_URL}" ;;
  *"services describe"*latestCreatedRevisionName*) echo "\${STUB_CREATED_REVISION:-${REVISION}}" ;;
  *"services describe"*latestReadyRevisionName*) echo "\${STUB_READY_REVISION:-${REVISION}}" ;;
  *"services describe"*status.traffic*) echo "\${STUB_SERVING_REVISION:-${REVISION}}" ;;
  *"revisions describe"*labels*) echo "\${STUB_SERVING_SHA:-}" ;;
  *"revisions describe"*) if [[ -n \${STUB_REVISION_IMAGE:-} ]]; then echo "$STUB_REVISION_IMAGE"; else cat "$STUB_WORKSPACE/image-ref"; fi ;;
  *version*) echo "Google Cloud SDK 0.0.0-stub" ;;
esac
exit 0
`,
  docker: `#!/usr/bin/env bash
printf 'docker %s\\n' "$*" >>"$STUB_LOG"
[[ $1 == login ]] && cat >/dev/null
exit 0
`,
  git: `#!/usr/bin/env bash
printf 'git %s\\n' "$*" >>"$STUB_LOG"
case "$1" in
  cat-file) [[ \${STUB_GIT_HAS_COMMIT:-yes} == yes ]] ;;
  fetch) exit "\${STUB_GIT_FETCH_STATUS:-0}" ;;
  merge-base) case \${STUB_DESCENDANT:-no} in yes) exit 0 ;; error) exit 128 ;; *) exit 1 ;; esac ;;
  *) exit 0 ;;
esac
`,
  crane: `#!/usr/bin/env bash
printf 'crane %s\\n' "$*" >>"$STUB_LOG"
case "$1" in
  auth) cat >/dev/null ;;
  digest)
    case "$2" in
      *:tested-*) [[ \${STUB_TESTED_MISSING:-no} == yes ]] && { echo "MANIFEST_UNKNOWN" >&2; exit 1; }; echo "${DIGEST}" ;;
      *crparent-cms*) echo "\${STUB_COPIED_DIGEST:-${DIGEST}}" ;;
      *) echo "${DIGEST}" ;;
    esac ;;
esac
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
case "$*" in
  *iamcredentials*)
    [[ \${STUB_ID_TOKEN_FAILS:-no} == yes ]] && exit 22
    printf '{\\n  "token": "fake-id-token"\\n}\\n'; exit 0 ;;
esac
if [[ $signed == yes && -n \${STUB_SIGNED_SEQUENCE:-} ]]; then
  n=$(cat "$STUB_LOG.signed" 2>/dev/null || echo 0)
  read -ra sequence <<<"$STUB_SIGNED_SEQUENCE"
  echo $((n + 1)) >"$STUB_LOG.signed"
  STUB_SIGNED_STATUS=\${sequence[n]:-\${sequence[-1]}}
fi
[[ -n $out && $out != /dev/null ]] && printf '{"status":"ready"}' >"$out"
if [[ $signed == yes ]]; then printf '%s' "\${STUB_SIGNED_STATUS:-200}"; else printf '%s' "\${STUB_ANONYMOUS_STATUS:-403}"; fi
`,
};

const steps: StepDefinitions = ({ given, and, when, then }) => {
  let dir = '';
  let env: Record<string, string> = {};
  let result: BashResult | undefined;
  let scripts: string[] = [];
  /** A fixture project to run from (its own `deploy/`), or undefined for the repository itself. */
  let project: string | undefined;

  const run = (script: string, args: string[]): BashResult =>
    project === undefined
      ? runBash(`scripts/ci/${script}`, args, env)
      : runBash(bashPath(path.join(repoRoot, 'scripts/ci', script)), args, env, project);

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
    project = undefined;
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

  const handOn = (files: Record<string, string>): void => {
    for (const [file, value] of Object.entries(files)) writeFileSync(path.join(workspace(), file), `${value}\n`);
  };

  /** What a deploy job that went ahead hands on: its status, the service URL and the revision it deployed. */
  const deployed = (): void => {
    handOn({ 'deploy-status': 'deployed', 'service-url': SERVICE_URL, revision: REVISION });
  };

  and('the workspace holds the service URL', deployed);
  and('the workspace holds the service URL and the deployed revision', deployed);
  and('the test deploy went ahead', () => {
    handOn({ 'deploy-status': 'deployed' });
  });

  and('the workspace holds the service URL but no revision', () => {
    handOn({ 'deploy-status': 'deployed', 'service-url': SERVICE_URL });
  });

  and('the workspace holds the service URL but no deploy status', () => {
    handOn({ 'service-url': SERVICE_URL, revision: REVISION });
  });

  /** What a skipped deploy job hands on (empty files keep persist_to_workspace happy). */
  and('the deploy was superseded', () => {
    handOn({ 'deploy-status': 'superseded', 'service-url': '', revision: '' });
  });

  and(/^the serving revision was deployed from commit "(.*)"$/, (sha: string) => {
    env['STUB_SERVING_SHA'] = sha;
  });

  and("that commit is a descendant of this pipeline's commit", () => {
    env['STUB_DESCENDANT'] = 'yes';
  });

  and('the serving revision has no commit-sha label', () => {
    env['STUB_SERVING_SHA'] = '';
  });

  and(/^the deploy status is "(.*)"$/, (status: string) => {
    handOn({ 'deploy-status': status, 'service-url': SERVICE_URL, revision: REVISION });
  });

  and('git cannot compare the commits', () => {
    env['STUB_DESCENDANT'] = 'error';
  });

  and(/^the output should say "(.*)"$/, (text: string) => {
    expect(result?.stdout).toContain(text);
  });

  and('the checkout does not have that commit', () => {
    env['STUB_GIT_HAS_COMMIT'] = 'no';
  });

  and('it cannot be fetched', () => {
    env['STUB_GIT_FETCH_STATUS'] = '128';
  });

  and(/^signed-in calls get (.*) in turn$/, (statuses: string) => {
    env['STUB_SIGNED_SEQUENCE'] = statuses.split(', ').join(' ');
  });

  and('the image has no tested tag', () => {
    env['STUB_TESTED_MISSING'] = 'yes';
  });

  and(/^the copied image has the digest "(.*)"$/, (digest: string) => {
    env['STUB_COPIED_DIGEST'] = digest;
  });

  and(/^the release tag is "(.*)"$/, (tag: string) => {
    env['CIRCLE_TAG'] = tag;
  });

  and(/^the workspace should not contain "(.*)"$/, (file: string) => {
    expect(existsSync(path.join(workspace(), file))).toBe(false);
  });

  and('gcloud cannot print an access token', () => {
    env['STUB_ACCESS_TOKEN_FAILS'] = 'yes';
  });

  and('the IAM Credentials API refuses to mint an identity token', () => {
    env['STUB_ID_TOKEN_FAILS'] = 'yes';
  });

  and(/^the service's invokers are "(.*)"$/, (members: string) => {
    env['STUB_INVOKERS'] = members;
  });

  and(/^anonymous calls get (\d+)$/, (status: string) => {
    env['STUB_ANONYMOUS_STATUS'] = status;
  });

  and(/^a project whose "(.*)" env file has mock sign-in off$/, (target: string) => {
    project = path.join(dir, 'project');
    mkdirSync(path.join(project, 'deploy'), { recursive: true });
    for (const name of ['test', 'prod']) {
      let text = readFileSync(path.join(repoRoot, `deploy/${name}.env.yaml`), 'utf8');
      if (name === target) {
        text = text
          .replace(/^AUTH_PROVIDER: .*$/m, 'AUTH_PROVIDER: "firebase"')
          .replace(/^ALLOW_MOCK_AUTH: .*$/m, 'ALLOW_MOCK_AUTH: "false"');
      }
      writeFileSync(path.join(project, 'deploy', `${name}.env.yaml`), text);
    }
  });

  and(/^the service does not exist yet$/, () => {
    env['STUB_SERVICE_EXISTS'] = 'no';
  });

  and(/^the new revision runs "(.*)"$/, (image: string) => {
    env['STUB_REVISION_IMAGE'] = image;
  });

  and(/^the latest ready revision is "(.*)"$/, (revision: string) => {
    env['STUB_READY_REVISION'] = revision;
  });

  and(/^the revision serving traffic is "(.*)"$/, (revision: string) => {
    env['STUB_SERVING_REVISION'] = revision;
  });

  and(/^(gcloud|curl|crane|git) should not have been called with "([^"]*)"$/, (tool: string, text: string) => {
    expect(calls(tool).filter((line) => line.includes(text))).toEqual([]);
  });

  and(/^(gcloud|crane) should have been called with "([^"]*)" before "([^"]*)"$/, (tool: string, first: string, second: string) => {
    const log = calls(tool);
    const a = log.findIndex((line) => line.includes(first));
    const b = log.findIndex((line) => line.includes(second));
    expect({ first: a >= 0, second: b >= 0, ordered: a < b }).toEqual({ first: true, second: true, ordered: true });
  });

  and('the IAM policy should only be read after the deploy', () => {
    const log = calls('gcloud');
    const deploy = log.findIndex((line) => line.startsWith('gcloud run deploy '));
    const firstRead = log.findIndex((line) => line.includes('get-iam-policy'));
    expect({ deployed: deploy >= 0, readAfter: firstRead > deploy }).toEqual({ deployed: true, readAfter: true });
  });

  and(/^the deploy should not use "(.*)"$/, (argument: string) => {
    const deploy = calls('gcloud').find((line) => line.startsWith('gcloud run deploy '));
    expect(deploy).toBeDefined();
    expect((deploy ?? '').split(' ')).not.toContain(argument);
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
    result = run(script, []);
  });

  when(/^"(.*)" runs with the workspace$/, (script: string) => {
    result = run(script, [bashPath(workspace())]);
  });

  when(
    /^"(.*)" runs for "(.*)" with "(.*)" access and (\d+) instances$/,
    (script: string, target: string, access: string, instances: string) => {
      result = run(script, [target, access, instances, bashPath(workspace())]);
    },
  );

  when(/^"(.*)" runs with "(.*)" access$/, (script: string, access: string) => {
    result = run(script, [access, bashPath(workspace())]);
  });

  then('it should succeed', () => {
    expect({ status: result?.status, stderr: result?.stderr }).toEqual({ status: 0, stderr: expect.anything() as unknown });
  });

  then(/^it should fail saying "(.*)"$/, (message: string) => {
    expect(result?.status).not.toBe(0);
    expect(result?.stderr).toContain(message);
  });

  and(/^(gcloud|docker|curl|crane|git) should have been called with "([^"]*)"$/, (tool: string, text: string) => {
    expect(calls(tool).some((line) => line.includes(text))).toBe(true);
  });

  and(/^(gcloud|docker|curl|crane) should not have been called$/, (tool: string) => {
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
