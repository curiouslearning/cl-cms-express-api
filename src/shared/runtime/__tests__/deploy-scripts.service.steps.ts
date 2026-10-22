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

  and(/^(gcloud|docker) should have been called with "([^"]*)"$/, (tool: string, text: string) => {
    expect(calls(tool).some((line) => line.includes(text))).toBe(true);
  });

  and(/^(gcloud|docker) should not have been called$/, (tool: string) => {
    expect(calls(tool)).toEqual([]);
  });

  and(/^the workspace "(.*)" should be the image by digest$/, (file: string) => {
    expect(readFileSync(path.join(workspace(), file), 'utf8').trim()).toBe(`${env['AR_REPO'] ?? ''}/api@${DIGEST}`);
  });

  and('no temporary files should remain', () => {
    expect(readdirSync(path.join(dir, 'tmp'))).toEqual([]);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'deploy-scripts.service.feature'))], [steps]);
