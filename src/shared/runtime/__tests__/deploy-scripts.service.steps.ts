import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { bashPath, repoRoot, runBash, type BashResult } from '@test/support/bash';
import { featurePath } from '@test/support/test-app';

const SHA = '0123456789abcdef0123456789abcdef01234567';
const DIGEST = `sha256:${'a'.repeat(64)}`;

/** What the publish-image job has: the test Environment's AR_REPO and the variables GitHub Actions sets. */
const TEST_VARIABLES: Record<string, string> = {
  AR_REPO: 'us-central1-docker.pkg.dev/cl-cms-test/cl-cms',
  GITHUB_SHA: SHA,
  GITHUB_SERVER_URL: 'https://github.com',
  GITHUB_REPOSITORY: 'curiouslearning/cl-cms-express-api',
};

const IMAGE = `us-central1-docker.pkg.dev/cl-cms-test/cl-cms/api@${DIGEST}`;
const INFRA_TOKEN = 'fake-infra-repo-token';

/** What the request-test-deploy job has: the repository's INFRA_REPO, the test Environment's INFRA_REPO_TOKEN, and GitHub's variables. */
const PIN_REQUEST_VARIABLES: Record<string, string> = {
  INFRA_REPO: 'curiouslearning/cl-cms-infra-tofu',
  INFRA_REPO_TOKEN: INFRA_TOKEN,
  GITHUB_SHA: SHA,
  GITHUB_REPOSITORY: 'curiouslearning/cl-cms-express-api',
};

/** Stub commands: each appends one line per call to $STUB_LOG and answers what the scripts need. */
const STUBS: Record<string, string> = {
  gcloud: `#!/usr/bin/env bash
printf 'gcloud %s\\n' "$*" >>"$STUB_LOG"
case "$*" in
  "auth print-access-token"*) echo fake-access-token ;;
  *"artifacts docker images describe"*)
    if [[ \${STUB_IMAGE_MISSING:-no} == yes && ! -f "$STUB_LOG.pushed" ]]; then
      echo "ERROR: (gcloud.artifacts.docker.images.describe) Image not found" >&2; exit 1
    fi
    echo "\${STUB_DIGEST-${DIGEST}}" ;;
esac
exit 0
`,
  docker: `#!/usr/bin/env bash
printf 'docker %s\\n' "$*" >>"$STUB_LOG"
[[ $1 == login ]] && cat >/dev/null
[[ $1 == push ]] && touch "$STUB_LOG.pushed"
exit 0
`,
  // `git clone` asks the askpass helper for the password as real git would, then makes a fake infra checkout (in the
  // last argument) whose propose-pin.sh records its arguments and SOURCE_REPO.
  git: `#!/usr/bin/env bash
printf 'git %s\\n' "$*" >>"$STUB_LOG"
if [[ $1 == clone ]]; then
  printf 'askpass %s\\n' "$("$GIT_ASKPASS" "Password for 'https://x-access-token@github.com': ")" >>"$STUB_LOG"
  dest=\${!#}
  mkdir -p "$dest/scripts/ci"
  cat >"$dest/scripts/ci/propose-pin.sh" <<'PIN'
printf 'propose-pin %s\\n' "$*" >>"$STUB_LOG"
printf 'propose-pin-env SOURCE_REPO=%s\\n' "$SOURCE_REPO" >>"$STUB_LOG"
PIN
fi
exit 0
`,
};

const steps: StepDefinitions = ({ given, and, when, then }) => {
  let dir = '';
  let env: Record<string, string> = {};
  let result: BashResult | undefined;
  let scripts: string[] = [];

  const workspace = (): string => path.join(dir, 'workspace');
  const log = (): string[] => {
    const file = path.join(dir, 'calls.log');
    return existsSync(file) ? readFileSync(file, 'utf8').split('\n') : [];
  };
  const calls = (tool: string): string[] => log().filter((line) => line.startsWith(`${tool} `));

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
      TMPDIR: bashPath(path.join(dir, 'tmp')),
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

  given('the test variables', () => {
    Object.assign(env, TEST_VARIABLES);
  });

  given('the pin request variables', () => {
    Object.assign(env, PIN_REQUEST_VARIABLES);
  });

  and('the workspace has the published image', () => {
    writeFileSync(path.join(workspace(), 'image-ref'), `${IMAGE}\n`);
  });

  and(/^no "(.*)"$/, (name: string) => {
    env = Object.fromEntries(Object.entries(env).filter(([key]) => key !== name));
  });

  and(/^"(.*)" is "(.*)"$/, (name: string, value: string) => {
    env[name] = value;
  });

  and(/^the registry reports the digest "(.*)"$/, (digest: string) => {
    env['STUB_DIGEST'] = digest;
  });

  and('the registry does not have the image yet', () => {
    env['STUB_IMAGE_MISSING'] = 'yes';
  });

  when(/^"(.*)" runs with the workspace$/, (script: string) => {
    result = runBash(`scripts/ci/${script}`, [bashPath(workspace())], env);
  });

  then('it should succeed', () => {
    expect({ status: result?.status, stderr: result?.stderr }).toEqual({ status: 0, stderr: expect.anything() as unknown });
  });

  then(/^it should fail saying "(.*)"$/, (message: string) => {
    expect(result?.status).not.toBe(0);
    expect(result?.stderr).toContain(message);
  });

  and(/^(gcloud|docker|git) should have been called with "([^"]*)"$/, (tool: string, text: string) => {
    expect(calls(tool).some((line) => line.includes(text))).toBe(true);
  });

  and(/^(gcloud|docker|git) should not have been called$/, (tool: string) => {
    expect(calls(tool)).toEqual([]);
  });

  and('git should have read the token through its askpass helper', () => {
    expect(calls('askpass')).toEqual([`askpass ${INFRA_TOKEN}`]);
  });

  and('no command line should contain the token', () => {
    const commands = log().filter((line) => line !== '' && !line.startsWith('askpass '));
    expect(commands.length).toBeGreaterThan(0);
    expect(commands.filter((line) => line.includes(INFRA_TOKEN))).toEqual([]);
  });

  and(/^the infra checkout's propose-pin should have been called with "(.*)"$/, (args: string) => {
    expect(calls('propose-pin')).toEqual([`propose-pin ${args.replace('<image>', IMAGE)}`]);
  });

  and(/^propose-pin should have run with "(.*)"$/, (setting: string) => {
    expect(calls('propose-pin-env')).toEqual([`propose-pin-env ${setting}`]);
  });

  and(/^the workspace "(.*)" should be the image by digest$/, (file: string) => {
    expect(readFileSync(path.join(workspace(), file), 'utf8').trim()).toBe(`${env['AR_REPO'] ?? ''}/api@${DIGEST}`);
  });

  and('no temporary files should remain', () => {
    expect(readdirSync(path.join(dir, 'tmp'))).toEqual([]);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'deploy-scripts.service.feature'))], [steps]);
