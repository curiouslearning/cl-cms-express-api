import { readFileSync } from 'node:fs';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { parse } from 'yaml';
import { repoRoot } from '@test/support/bash';
import { featurePath } from '@test/support/test-app';

type Step = string | Record<string, unknown>;

interface Job {
  docker?: { image: string }[];
  executor?: string;
  steps: Step[];
}

interface WorkflowJob {
  /** The job definition used (the key in `jobs:`). */
  job: string;
  /** The instance name (`name:` or the job key). */
  name: string;
  params: Record<string, unknown>;
}

interface Config {
  version: number;
  orbs?: unknown;
  executors: Record<string, { docker?: { image: string }[] }>;
  commands: Record<string, { steps: Step[] }>;
  jobs: Record<string, Job>;
  workflows: Record<string, { jobs: (string | Record<string, Record<string, unknown> | null>)[] }>;
}

/** The text of a step: the command of a `run`, or the name of a built-in step or reusable command. */
function stepText(step: Step): string {
  if (typeof step === 'string') return step;
  const [name, body] = Object.entries(step)[0] ?? ['', undefined];
  if (name === 'run') {
    if (typeof body === 'string') return body;
    const command = (body as { command?: unknown }).command;
    return typeof command === 'string' ? command : '';
  }
  return name;
}

const steps: StepDefinitions = ({ given, then, and }) => {
  let raw = '';
  let config: Config;

  const workflowJobs = (workflow: string): WorkflowJob[] => {
    const entries = config.workflows[workflow]?.jobs ?? [];
    return entries.map((entry) => {
      if (typeof entry === 'string') return { job: entry, name: entry, params: {} };
      const [job, params] = Object.entries(entry)[0] ?? ['', null];
      const values = params ?? {};
      return { job, name: typeof values['name'] === 'string' ? values['name'] : job, params: values };
    });
  };

  const instance = (workflow: string, name: string): WorkflowJob => {
    const found = workflowJobs(workflow).find((job) => job.name === name);
    expect(found).toBeDefined();
    return found as WorkflowJob;
  };

  /** A job's steps with reusable commands expanded. */
  const expandedSteps = (job: string): string[] =>
    (config.jobs[job]?.steps ?? []).flatMap((step) => {
      const text = stepText(step);
      const command = config.commands[text];
      return command ? command.steps.map(stepText) : [text];
    });

  const logsIn = (job: string): boolean => expandedSteps(job).some((text) => text.includes('scripts/ci/gcp-auth.sh'));

  given('the CircleCI config', () => {
    raw = readFileSync(path.join(repoRoot, '.circleci/config.yml'), 'utf8');
    config = parse(raw) as Config;
  });

  then(/^its version should be (.*)$/, (version: string) => {
    expect(String(config.version)).toBe(version);
  });

  and('it should use no orbs', () => {
    expect(config.orbs).toBeUndefined();
  });

  and('every Docker image should be pinned to an exact version', () => {
    const images = [...Object.values(config.executors), ...Object.values(config.jobs)].flatMap(
      (holder) => holder.docker?.map((entry) => entry.image) ?? [],
    );
    expect(images.length).toBeGreaterThan(0);
    for (const image of images) expect(image).toMatch(/^[\w./-]+:\d+(\.\d+){2}$/);
  });

  and(/^every remote Docker should be pinned to "(.*)"$/, (version: string) => {
    const remotes = Object.values(config.jobs).flatMap((job) =>
      job.steps.filter((step): step is Record<string, unknown> => typeof step !== 'string' && 'setup_remote_docker' in step),
    );
    expect(remotes.length).toBeGreaterThan(0);
    for (const remote of remotes) expect(remote['setup_remote_docker']).toEqual({ version });
  });

  then(/^the job "(.*)" should run, in order$/, (job: string, table: { command: string }[]) => {
    const texts = expandedSteps(job);
    let previous = -1;
    for (const { command } of table) {
      const index = texts.findIndex((text, i) => i > previous && text.trim().startsWith(command.trim()));
      expect({ command, found: index > previous }).toEqual({ command, found: true });
      previous = index;
    }
  });

  and(/^the job "(.*)" should cache npm on "(.*)"$/, (job: string, file: string) => {
    const jobSteps = config.jobs[job]?.steps ?? [];
    const save = jobSteps.find((step) => typeof step !== 'string' && 'save_cache' in step) as
      | { save_cache: { key: string; paths: string[] } }
      | undefined;
    const restore = jobSteps.find((step) => typeof step !== 'string' && 'restore_cache' in step) as
      | { restore_cache: { keys: string[] } }
      | undefined;
    expect(save?.save_cache.key).toContain(`{{ checksum "${file}" }}`);
    expect(save?.save_cache.paths).toContain('~/.npm');
    expect(restore?.restore_cache.keys).toContain(save?.save_cache.key);
  });

  and(/^the job "(.*)" should store test results from "(.*)" even when tests fail$/, (job: string, dir: string) => {
    const store = (config.jobs[job]?.steps ?? []).find(
      (step) => typeof step !== 'string' && 'store_test_results' in step,
    ) as { store_test_results: { path: string; when?: string } } | undefined;
    expect(store?.store_test_results).toEqual({ path: dir, when: 'always' });
    expect(raw).toContain(`JEST_JUNIT_OUTPUT_DIR: ${dir}`);
  });

  and(/^in the workflow "(.*)", "(.*)" should have no context and no filters$/, (workflow: string, name: string) => {
    const { params } = instance(workflow, name);
    expect(params['context']).toBeUndefined();
    expect(params['filters']).toBeUndefined();
  });

  then(/^in the workflow "(.*)", the jobs should be chained$/, (workflow: string, table: { job: string; requires: string }[]) => {
    for (const { job, requires } of table) expect(instance(workflow, job).params['requires']).toEqual([requires]);
  });

  and(
    /^in the workflow "(.*)", "(.*)", "(.*)" and "(.*)" should run only on "(.*)" with the context "(.*)"$/,
    (workflow: string, a: string, b: string, c: string, branch: string, context: string) => {
      for (const name of [a, b, c]) {
        const { params } = instance(workflow, name);
        expect({ name, context: params['context'], filters: params['filters'] }).toEqual({
          name,
          context,
          filters: { branches: { only: branch } },
        });
      }
    },
  );

  and(
    /^in the workflow "([^"]*)", "([^"]*)" should run only on "([^"]*)" with the context "([^"]*)"$/,
    (workflow: string, name: string, branch: string, context: string) => {
      const { params } = instance(workflow, name);
      expect({ context: params['context'], filters: params['filters'] }).toEqual({
        context,
        filters: { branches: { only: branch } },
      });
    },
  );

  and(
    /^the job "([^"]*)" should hand on "([^"]*)", "([^"]*)" and "([^"]*)" through the workspace$/,
    (job: string, a: string, b: string, c: string) => {
    const persist = (config.jobs[job]?.steps ?? []).find(
      (step) => typeof step !== 'string' && 'persist_to_workspace' in step,
    ) as { persist_to_workspace: { root: string; paths: string[] } } | undefined;
      expect(persist?.persist_to_workspace).toEqual({ root: 'workspace', paths: [a, b, c] });
    },
  );

  and(/^the job "([^"]*)" should run "([^"]*)" after logging in to GCP$/, (job: string, command: string) => {
    const texts = expandedSteps(job);
    const login = texts.findIndex((text) => text.includes('scripts/ci/gcp-auth.sh'));
    const run = texts.findIndex((text) => text.includes(command));
    expect({ login: login >= 0, after: run > login }).toEqual({ login: true, after: true });
  });

  and(/^the job "([^"]*)" should run "([^"]*)" before "([^"]*)"$/, (job: string, first: string, second: string) => {
    const texts = expandedSteps(job);
    const a = texts.findIndex((text) => text.includes(first));
    const b = texts.findIndex((text) => text.includes(second));
    expect({ first: a >= 0, ordered: a < b }).toEqual({ first: true, ordered: true });
  });

  and(
    /^in the workflow "(.*)", "(.*)" should deploy "(.*)" with "(.*)" access and at most (\d+) instances$/,
    (workflow: string, name: string, env: string, access: string, instances: string) => {
      const { job, params } = instance(workflow, name);
      expect(job).toBe('deploy');
      expect(params).toMatchObject({ env, access, 'max-instances': Number(instances) });
    },
  );

  and(/^in the workflow "(.*)", "(.*)" should check "(.*)" access$/, (workflow: string, name: string, access: string) => {
    const { job, params } = instance(workflow, name);
    expect(job).toBe('smoke-test');
    expect(params['access']).toBe(access);
  });

  and(/^the config should mark where P3's "(.*)" goes$/, (job: string) => {
    expect(raw).toMatch(new RegExp(`#.*P3.*${job}|#.*${job}.*P3`));
  });

  then(
    /^every job in the workflow "(.*)" should run only for tags matching "(.*)" and no branch$/,
    (workflow: string, pattern: string) => {
      const jobs = workflowJobs(workflow);
      expect(jobs.length).toBeGreaterThan(0);
      for (const { name, params } of jobs) {
        expect({ name, filters: params['filters'] }).toEqual({
          name,
          filters: { tags: { only: pattern }, branches: { ignore: '/.*/' } },
        });
      }
    },
  );

  and(/^in the workflow "(.*)", "(.*)" should be an approval with no requirements$/, (workflow: string, name: string) => {
    const { params } = instance(workflow, name);
    expect(params['type']).toBe('approval');
    expect(params['requires']).toBeUndefined();
    expect(config.jobs[name]).toBeUndefined();
  });

  and(
    /^in the workflow "(.*)", every job but "(.*)" should use the context "(.*)"$/,
    (workflow: string, except: string, context: string) => {
      for (const { name, params } of workflowJobs(workflow).filter((job) => job.name !== except)) {
        expect({ name, context: params['context'] }).toEqual({ name, context });
      }
    },
  );

  const sharesGroup = (workflow: string, names: string[], group: string): void => {
    for (const name of names) {
      expect({ name, group: instance(workflow, name).params['serial-group'] }).toEqual({ name, group });
    }
  };

  then(
    /^in the workflow "([^"]*)", "([^"]*)", "([^"]*)" and "([^"]*)" should share the serial group "([^"]*)"$/,
    (workflow: string, a: string, b: string, c: string, group: string) => {
      sharesGroup(workflow, [a, b, c], group);
    },
  );

  and(
    /^in the workflow "([^"]*)", "([^"]*)" and "([^"]*)" should share the serial group "([^"]*)"$/,
    (workflow: string, a: string, b: string, group: string) => {
      sharesGroup(workflow, [a, b], group);
    },
  );

  then('every workflow job that logs in to GCP should use a context', () => {
    const all = Object.keys(config.workflows).flatMap(workflowJobs);
    const gcp = all.filter(({ job }) => logsIn(job));
    expect(gcp.length).toBeGreaterThan(0);
    for (const { name, params } of gcp) expect({ name, hasContext: typeof params['context'] === 'string' }).toEqual({ name, hasContext: true });
  });

  and(/^the jobs "(.*)" and "(.*)" should check the deploy settings before logging in to GCP$/, (a: string, b: string) => {
    for (const job of [a, b]) {
      const texts = expandedSteps(job);
      const check = texts.findIndex((text) => text.includes('scripts/ci/check-deploy-env.sh'));
      const login = texts.findIndex((text) => text.includes('scripts/ci/gcp-auth.sh'));
      expect({ job, check: check >= 0, before: check < login }).toEqual({ job, check: true, before: true });
    }
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'pipeline.service.feature'))], [steps]);
