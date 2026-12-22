import { DrizzleQueryError } from 'drizzle-orm';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { describeDatabaseError, isDatabaseFailure, markDatabaseDeployment } from '../startup';

const URL = 'postgres://cms:s3cret@db.example.org:6543/cms';
const CLOUD_SQL = {
  poolMax: 8,
  idleMs: 30_000,
  connectTimeoutMs: 10_000,
  cloudSql: {
    instanceConnectionName: 'cl-cms-test:us-central1:cl-cms-test-pg',
    user: 'cl-cms-api-runtime@cl-cms-test.iam',
    database: 'cms',
    ipType: 'PUBLIC' as const,
  },
};

const coded = (code: string, message: string): Error => Object.assign(new Error(message), { code });

const steps: StepDefinitions = ({ when, then, and }) => {
  let explanation = '';

  when(/^the start-up fails with the error code "(.*)" and the message "(.*)"$/, (code: string, message: string) => {
    explanation = describeDatabaseError(coded(code, message), URL);
  });

  when(/^the start-up on Cloud SQL fails with the error code "(.*)" and the message "(.*)"$/, (code: string, message: string) => {
    explanation = describeDatabaseError(coded(code, message), CLOUD_SQL);
  });

  when(
    /^the start-up with the password from the file "(.*)" fails with the error code "(.*)" and the message "(.*)"$/,
    (file: string, code: string, message: string) => {
      explanation = describeDatabaseError(coded(code, message), { url: URL, passwordFile: file });
    },
  );

  when(/^the start-up fails with a query error wrapping the code "(.*)"$/, (code: string) => {
    const wrapped = new Error('Failed query: select ... from "manifests"', { cause: coded(code, 'relation missing') });
    explanation = describeDatabaseError(wrapped, URL);
  });

  // As pg-pool throws it (the client's own error as its cause, no code), wrapped by drizzle's query error.
  const timedOut = (message: string): Error =>
    new Error('Failed query: select 1', {
      cause: new Error(message, { cause: new Error('Connection terminated unexpectedly') }),
    });

  when(/^the start-up fails with a query error wrapping the message "(.*)"$/, (message: string) => {
    explanation = describeDatabaseError(timedOut(message), URL);
  });

  when(/^the start-up on Cloud SQL fails with the message "(.*)"$/, (message: string) => {
    explanation = describeDatabaseError(timedOut(message), CLOUD_SQL);
  });

  when(/^the start-up fails with the value "(.*)"$/, (value: string) => {
    explanation = describeDatabaseError(value, URL);
  });

  // What a db command can fail with, by the outline's words (Git Issue #152): the database's own failures, then others.
  const failures: Record<string, () => unknown> = {
    'an error with the code "42P01"': () => coded('42P01', 'relation "manifests" does not exist'),
    'an error with the code "XX000"': () => coded('XX000', 'internal error'),
    'an error with the code "ECONNREFUSED"': () => coded('ECONNREFUSED', 'connect ECONNREFUSED 127.0.0.1:5432'),
    'a query error wrapping the code "23505"': () =>
      new Error('Failed query: insert into "languages" ...', { cause: coded('23505', 'duplicate key value violates unique constraint') }),
    // As pg-pool throws it when no connection comes free in time (no cause of its own), wrapped in a query error.
    'a query error wrapping the message "timeout exceeded when trying to connect"': () =>
      new Error('Failed query: select 1', { cause: new Error('timeout exceeded when trying to connect') }),
    // As drizzle-orm 0.45 throws it when the server closes the connection while connecting: no code anywhere.
    "drizzle's query error around a connection closed without a code": () =>
      new DrizzleQueryError('select 1', [], new Error('Connection terminated unexpectedly')),
    'an error with the code "EACCES"': () => coded('EACCES', "EACCES: permission denied, mkdir '/srv/bundles/out'"),
    'an error with the code "ENOENT"': () => coded('ENOENT', "ENOENT: no such file or directory, open '/srv/bundles/out/bundle.json'"),
    'an error with the code "EPERM"': () => coded('EPERM', "EPERM: operation not permitted, open '/srv/bundles/out/bundle.json'"),
    'an error with the code "ERR_INVALID_ARG_TYPE"': () => coded('ERR_INVALID_ARG_TYPE', 'The "path" argument must be of type string'),
    'an error wrapping an error with the code "ENOENT"': () =>
      new Error('could not read the bundle', { cause: coded('ENOENT', "ENOENT: no such file or directory, open '/srv/bundles/in/bundle.json'") }),
    'an error wrapping an error with no code': () => new Error('could not write the bundle', { cause: new Error('the disk is full') }),
    'the value "boom"': () => 'boom',
  };
  let failure: unknown;

  when(/^a db command fails with (.*)$/, (name: string) => {
    const make = failures[name];
    if (!make) throw new Error(`No failure "${name}"`);
    failure = make();
  });

  then(/^the failure should be the database's: (yes|no)$/, (answer: string) => {
    expect(isDatabaseFailure(failure)).toBe(answer === 'yes');
  });

  let marked: string[] = [];
  let warnings: string[] = [];

  when(
    /^the server prepares its database with CMS_DEPLOYMENT "(.*)" and marking (succeeds|fails)$/,
    async (deployment: string, outcome: string) => {
      marked = [];
      warnings = [];
      await markDatabaseDeployment({
        db: {} as never,
        deployment: deployment === '' ? undefined : deployment,
        logger: {
          warn: (message: string) => {
            warnings.push(message);
          },
        },
        mark: (_db, name) => {
          marked.push(name);
          return outcome === 'fails' ? Promise.reject(new Error('permission denied for database cms')) : Promise.resolve();
        },
      });
    },
  );

  then(/^the database should (have been marked "(.*)"|not have been marked)$/, (_phrase: string, name: string | undefined) => {
    expect(marked).toEqual(name === undefined ? [] : [name]);
  });

  and(/^(\d+) warning "(.*)" should have been logged$/, (count: string, message: string) => {
    expect(warnings.filter((warning) => warning === message)).toHaveLength(Number(count));
  });

  then(/^the explanation should contain "(.*)"$/, (text: string) => {
    expect(explanation).toContain(text);
  });

  and(/^the explanation should not contain "(.*)"$/, (text: string) => {
    expect(explanation).not.toContain(text);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'startup.service.feature'))], [steps]);
