import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { DB_EXIT, DbCommandError, exitCodeOf, outcomeOf } from '../exit-codes';
import type { JournalEntry } from '../migrations';
import { headOf, pendingOf, planRollback, type AppliedMigration, type RollbackPlan, type RollbackTarget } from '../rollback-plan';

const list = (text: string): string[] =>
  text
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '');

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let journal: JournalEntry[] = [];
  let applied: AppliedMigration[] = [];
  let plan: RollbackPlan | undefined;
  let failure: unknown;
  let thrown: unknown;

  given(/^a journal of "(.*)"$/, (tags: string) => {
    journal = list(tags).map((tag, idx) => ({ idx, tag, when: 1_000 + idx }));
    applied = [];
    plan = undefined;
    failure = undefined;
  });

  const appliedRows = (tags: string): AppliedMigration[] =>
    list(tags).map((tag) => {
      const entry = journal.find((candidate) => candidate.tag === tag);
      if (!entry) throw new Error(`No journal entry ${tag}`);
      return { createdAt: entry.when };
    });

  given(/^the database has applied "([^"]*)"$/, (tags: string) => {
    // Shuffled: the planner must not rely on the order rows come back in.
    applied = appliedRows(tags).reverse();
  });

  given(/^the database has applied "(.*)" and a migration created at (\d+)$/, (tags: string, createdAt: string) => {
    applied = [...appliedRows(tags), { createdAt: Number(createdAt) }];
  });

  const planFor = (target: RollbackTarget): void => {
    try {
      plan = planRollback(journal, applied, target);
    } catch (error: unknown) {
      failure = error;
    }
  };

  when(/^I plan a rollback to "(.*)"$/, (to: string) => {
    planFor({ to });
  });

  when(/^I plan a rollback of (\d+) steps$/, (count: string) => {
    planFor({ steps: Number(count) });
  });

  then(/^the plan should roll back "(.*)"$/, (tags: string) => {
    expect(failure).toBeUndefined();
    expect(plan?.steps.map((entry) => entry.tag)).toEqual(list(tags));
  });

  and(/^the plan should go from "(.*)" to "(.*)"$/, (from: string, to: string) => {
    expect({ from: plan?.from, to: plan?.to }).toEqual({ from, to });
  });

  then(/^planning should fail with exit code (\d+) and "(.*)"$/, (code: string, message: string) => {
    expect(failure).toBeInstanceOf(DbCommandError);
    expect(exitCodeOf(failure)).toBe(Number(code));
    expect((failure as Error).message).toContain(message);
  });

  then(/^the head should be "(.*)"$/, (head: string) => {
    expect(headOf(journal, applied)).toBe(head);
  });

  and(/^the pending migrations should be "(.*)"$/, (tags: string) => {
    const pending = headOf(journal, applied) === 'unknown' ? [] : pendingOf(journal, applied);
    expect(pending.map((entry) => entry.tag)).toEqual(list(tags));
  });

  const errors: Record<string, () => unknown> = {
    'a usage error': () => new DbCommandError('x', DB_EXIT.usage),
    'a data-loss refusal': () => new DbCommandError('x', DB_EXIT.dataLoss),
    'an irreversible refusal': () => new DbCommandError('x', DB_EXIT.irreversible),
    'a deployment refusal': () => new DbCommandError('x', DB_EXIT.deployment),
    'an unknown-migration refusal': () => new DbCommandError('x', DB_EXIT.unknownMigration),
    'a plain error': () => new Error('x'),
    'a thrown string': () => 'x',
  };

  when(/^a db command fails with (.*)$/, (name: string) => {
    const make = errors[name];
    if (!make) throw new Error(`No error "${name}"`);
    thrown = make();
  });

  then(/^the exit code should be (\d+) and the outcome "(.*)"$/, (code: string, outcome: string) => {
    expect(exitCodeOf(thrown)).toBe(Number(code));
    expect(outcomeOf(thrown)).toBe(outcome);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'rollback.service.feature'))], [steps]);
