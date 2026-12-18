import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { parse } from 'yaml';
import { repoRoot } from '@test/support/bash';
import { featurePath } from '@test/support/test-app';

interface Step {
  name?: string;
  uses?: string;
  run?: string;
  with?: Record<string, string>;
  env?: Record<string, string>;
}

interface Job {
  needs?: string | string[];
  strategy?: { matrix?: Record<string, unknown> };
  services?: Record<string, { image?: string }>;
  if?: string;
  environment?: string | { name: string };
  permissions?: Record<string, string>;
  concurrency?: { group: string; 'cancel-in-progress'?: boolean };
  env?: Record<string, string>;
  steps?: Step[];
}

interface Workflow {
  on: Record<string, unknown> | string | string[];
  permissions?: Record<string, string>;
  jobs: Record<string, Job>;
}

const WORKFLOWS = path.join(repoRoot, '.github/workflows');

const readWorkflow = (file: string): Workflow => parse(readFileSync(path.join(WORKFLOWS, file), 'utf8')) as Workflow;

const steps: StepDefinitions = ({ given, then, and }) => {
  let workflow: Workflow;
  let all: Record<string, Workflow> = {};

  const job = (name: string): Job => {
    const found = workflow.jobs[name];
    expect(found).toBeDefined();
    return found as Job;
  };

  given(/^the workflow "(.*)"$/, (file: string) => {
    workflow = readWorkflow(file);
  });

  given('every workflow', () => {
    all = Object.fromEntries(
      readdirSync(WORKFLOWS)
        .filter((file) => /\.ya?ml$/.test(file))
        .map((file) => [file, readWorkflow(file)]),
    );
    expect(Object.keys(all).length).toBeGreaterThan(0);
  });

  then(/^the job "([^"]*)" should need (.*)$/, (name: string, list: string) => {
    const expected = [...list.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
    const needs = job(name).needs ?? [];
    expect([...(Array.isArray(needs) ? needs : [needs])].sort()).toEqual(expected.sort());
  });

  and(/^the job "(.*)" should run only on a push to "(.*)"$/, (name: string, branch: string) => {
    expect(job(name).if).toBe(`github.event_name == 'push' && github.ref == 'refs/heads/${branch}'`);
  });

  and(/^the job "(.*)" should run in the Environment "(.*)"$/, (name: string, environment: string) => {
    const value = job(name).environment;
    expect(typeof value === 'string' ? value : value?.name).toBe(environment);
  });

  and(/^the job "(.*)" should have the permissions$/, (name: string, table: { permission: string; access: string }[]) => {
    expect(job(name).permissions).toEqual(Object.fromEntries(table.map((row) => [row.permission, row.access])));
  });

  and(
    /^the job "(.*)" should run "(.*)" after the step using "(.*)"$/,
    (name: string, command: string, action: string) => {
      const jobSteps = job(name).steps ?? [];
      const login = jobSteps.findIndex((step) => step.uses?.startsWith(`${action}@`));
      const run = jobSteps.findIndex((step) => step.run?.includes(command));
      expect({ login: login >= 0, after: run > login }).toEqual({ login: true, after: true });
    },
  );

  and(/^the job "([^"]*)" should run "([^"]*)"$/, (name: string, command: string) => {
    expect((job(name).steps ?? []).some((step) => step.run?.includes(command))).toBe(true);
  });

  and(/^the job "([^"]*)" should not run "([^"]*)"$/, (name: string, command: string) => {
    expect((job(name).steps ?? []).filter((step) => step.run?.includes(command))).toEqual([]);
  });

  then(/^the job "(.*)" should run the matrix "(.*)" over (.*)$/, (name: string, key: string, list: string) => {
    const expected = [...list.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
    const values = job(name).strategy?.matrix?.[key];
    expect(Array.isArray(values) ? values.map(String) : values).toEqual(expected);
  });

  and(/^the job "(.*)" should have a "(.*)" service$/, (name: string, image: string) => {
    // Pinned by digest: `postgres:16.14@sha256:...`.
    const images = Object.values(job(name).services ?? {}).map((service) => service.image ?? '');
    expect(images.filter((value) => value.startsWith(`${image}@sha256:`))).toHaveLength(1);
  });

  and(
    /^the job "([^"]*)" should run "([^"]*)" with its shard of (\d+) and the coverage threshold off$/,
    (name: string, command: string, total: string) => {
      const line = `${command} -- --shard="$SHARD/${total}" --coverageThreshold='{}'`;
      expect((job(name).steps ?? []).filter((step) => step.run?.includes(line))).toHaveLength(1);
    },
  );

  and(/^the job "([^"]*)" should set "([^"]*)" to "(\$\{\{ [^"]* \}\})"$/, (name: string, variable: string, value: string) => {
    const step = (job(name).steps ?? []).find((candidate) => candidate.run?.includes(`$${variable}`));
    expect(step?.env?.[variable]).toBe(value);
  });

  and(/^the job "(.*)" should set "(.*)" to the matrix "(.*)"$/, (name: string, variable: string, key: string) => {
    const step = (job(name).steps ?? []).find((candidate) => candidate.run?.includes(`$${variable}`));
    expect(step?.env?.[variable]).toBe(`\${{ matrix.${key} }}`);
  });

  and(/^the job "(.*)" should keep "(.*)" as the artifact "(.*)"$/, (name: string, file: string, artifact: string) => {
    const uploads = (job(name).steps ?? []).filter((step) => step.uses?.startsWith('actions/upload-artifact@'));
    expect(uploads.map((step) => step.with)).toContainEqual(
      expect.objectContaining({ name: artifact, path: file, 'if-no-files-found': 'error' }),
    );
  });

  and(/^the job "(.*)" should keep its artifacts for (\d+) days$/, (name: string, days: string) => {
    // Long enough for a late re-run of test-db alone to find every shard's report.
    const uploads = (job(name).steps ?? []).filter((step) => step.uses?.startsWith('actions/upload-artifact@'));
    expect(uploads.length).toBeGreaterThan(0);
    expect(uploads.map((step) => Number(step.with?.['retention-days']))).toEqual(uploads.map(() => Number(days)));
  });

  and(/^the job "(.*)" should always run, even when the run was cancelled$/, (name: string) => {
    // A skipped job reads as a passing check, so a cancelled run must leave test-db red, not skipped.
    expect(job(name).if).toBe('${{ always() }}');
  });

  and(
    /^the job "(.*)" should first fail unless the result of "(.*)" is "(.*)"$/,
    (name: string, needed: string, result: string) => {
      const first = (job(name).steps ?? [])[0];
      const variable = Object.entries(first?.env ?? {}).find(
        ([, value]) => value === `\${{ needs.${needed}.result }}`,
      )?.[0];
      expect(variable).toBeDefined();
      expect(first?.run).toContain(`[ "$${String(variable)}" != ${result} ]`);
      expect(first?.run).toContain('exit 1');
    },
  );

  and(/^the job "(.*)" should not set any "(.*)" variable$/, (name: string, prefix: string) => {
    expect(Object.keys(job(name).env ?? {}).filter((key) => key.startsWith(prefix))).toEqual([]);
  });

  and(
    /^the job "(.*)" should be in the concurrency group "(.*)", never cancelled$/,
    (name: string, group: string) => {
      expect(job(name).concurrency).toEqual({ group, 'cancel-in-progress': false });
    },
  );

  type Trigger = { branches?: string[] } | null;

  then(/^it should have only the triggers (.*)$/, (list: string) => {
    const expected = [...list.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
    expect(Object.keys(workflow.on as Record<string, Trigger>).sort()).toEqual(expected.sort());
  });

  and(/^it should run on a pull request into (.*)$/, (list: string) => {
    const expected = [...list.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
    const trigger = (workflow.on as Record<string, Trigger>)['pull_request'];
    // Exactly { branches: [...] }: no paths, types or branches-ignore narrowing it.
    expect(trigger && { ...trigger, branches: [...(trigger.branches ?? [])].sort() }).toEqual({
      branches: expected.sort(),
    });
  });

  and(/^it should run on a push to "(.*)" only$/, (branch: string) => {
    expect((workflow.on as Record<string, Trigger>)['push']).toEqual({ branches: [branch] });
  });

  then('it should only run by hand', () => {
    expect(Object.keys(workflow.on as Record<string, unknown>)).toEqual(['workflow_dispatch']);
  });

  and('it should grant no permissions', () => {
    expect(workflow.permissions).toEqual({});
    for (const [name, value] of Object.entries(workflow.jobs)) {
      expect({ name, permissions: value.permissions }).toEqual({ name, permissions: undefined });
    }
  });

  and(/^every job should only run steps that print an error and "(.*)"$/, (exit: string) => {
    const jobs = Object.values(workflow.jobs);
    expect(jobs.length).toBeGreaterThan(0);
    for (const value of jobs) {
      const jobSteps = value.steps ?? [];
      expect(jobSteps.length).toBeGreaterThan(0);
      for (const step of jobSteps) {
        expect(step.uses).toBeUndefined();
        expect(step.run).toContain('::error::');
        expect(step.run?.trim().endsWith(exit)).toBe(true);
      }
    }
  });

  /** Every (workflow file, job name) pair whose job matches. */
  const jobsWhere = (match: (value: Job) => boolean): string[] =>
    Object.entries(all).flatMap(([file, value]) =>
      Object.entries(value.jobs)
        .filter(([, candidate]) => match(candidate))
        .map(([name]) => `${file}:${name}`),
    );

  then(/^only the job "(.*)" in "(.*)" should use "(.*)"$/, (name: string, file: string, action: string) => {
    expect(jobsWhere((value) => (value.steps ?? []).some((step) => step.uses?.startsWith(`${action}@`)))).toEqual([
      `${file}:${name}`,
    ]);
  });

  and(/^only the job "(.*)" in "(.*)" should ask for "id-token: write"$/, (name: string, file: string) => {
    for (const [workflowFile, value] of Object.entries(all)) {
      expect({ workflowFile, idToken: value.permissions?.['id-token'] }).toEqual({ workflowFile, idToken: undefined });
    }
    expect(jobsWhere((value) => value.permissions?.['id-token'] === 'write')).toEqual([`${file}:${name}`]);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'workflows.service.feature'))], [steps]);
