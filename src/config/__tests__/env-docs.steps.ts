import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { ENV_KEYS } from '../env';

const root = path.resolve(__dirname, '../../..');
const read = (file: string): string => readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');

const ACTIVE = /^([A-Z][A-Z0-9_]*)=/;
const PLANNED = /^#\s?([A-Z][A-Z0-9_]*)=(.*)$/;

const steps: StepDefinitions = ({ given, then }) => {
  let readKeys: string[];
  let exampleLines: string[];
  let readme: string;

  const active = (): string[] => exampleLines.flatMap((line) => ACTIVE.exec(line)?.[1] ?? []);
  const planned = (): { key: string; value: string }[] =>
    exampleLines.flatMap((line) => {
      const match = PLANNED.exec(line);
      return match?.[1] ? [{ key: match[1], value: (match[2] ?? '').trim() }] : [];
    });

  // Read before the schema (in server.ts): an active line in .env would be meaningless, so they stay commented.
  const BOOTSTRAP_KEYS = ['ENV_FILE'];

  given('the variables the server reads', () => {
    readKeys = ENV_KEYS.filter((key) => !BOOTSTRAP_KEYS.includes(key));
  });

  then(/^"(.*)" should be a commented-out line in "(.*)"$/, (key: string) => {
    expect(planned().map((p) => p.key)).toContain(key);
    expect(active()).not.toContain(key);
  });

  then(/^"(.*)" should not be a variable the server reads$/, (key: string) => {
    expect(readKeys).not.toContain(key);
  });

  then(/^"(.*)" should be a variable the server reads$/, (key: string) => {
    expect(readKeys).toContain(key);
  });

  then(/^"(.*)" should set "(.*)" to "(.*)"$/, (_file: string, key: string, value: string) => {
    expect(exampleLines).toContain(`${key}=${value}`);
  });

  then(/^"(.*)" should mention "(.*)" and "(.*)"$/, (file: string, first: string, second: string) => {
    expect(read(file)).toContain(first);
    expect(read(file)).toContain(second);
  });

  then(/^no line of "(.*)" or "(.*)" should tell to install Postgres natively$/, (first: string, second: string) => {
    const lines = [...read(first).split('\n'), ...read(second).split('\n')];
    expect(lines.filter((line) => /installed natively|quick add → postgresql|initdb -d/i.test(line))).toEqual([]);
  });

  then(/^every host port published in "(.*)" or "(.*)" should be bound to 127\.0\.0\.1$/, (first: string, second: string) => {
    const published = [...`${read(first)}\n${read(second)}`.matchAll(/(?:^|\s)-p\s+(\S+)/g)].map((m) => m[1] ?? '');
    expect(published.length).toBeGreaterThan(0);
    expect(published.filter((port) => !port.startsWith('127.0.0.1:'))).toEqual([]);
  });

  then('the repository should have no Docker Compose file', () => {
    const names = ['docker-compose.yml', 'docker-compose.yaml', 'compose.yml', 'compose.yaml'];
    expect(names.filter((name) => existsSync(path.join(root, name)))).toEqual([]);
  });

  given(/^the documented variables in "(.*)" and "(.*)"$/, (example: string, doc: string) => {
    exampleLines = read(example).split('\n');
    readme = read(doc);
  });

  then(/^every variable the server reads should be an active line in "(.*)"$/, () => {
    expect(readKeys.filter((key) => !active().includes(key))).toEqual([]);
  });

  then(/^every variable the server reads should be described in "(.*)"$/, () => {
    expect(readKeys.filter((key) => !readme.includes(`| \`${key}\``))).toEqual([]);
  });

  then(/^every active line in "(.*)" should be a variable the server reads$/, () => {
    expect(active().filter((key) => !readKeys.includes(key))).toEqual([]);
  });

  then(/^every commented-out variable in "(.*)" should be listed in "(.*)"$/, () => {
    expect(planned().filter(({ key }) => !readme.includes(`\`${key}\``))).toEqual([]);
  });

  then(/^no commented-out variable in "(.*)" should have a value$/, () => {
    expect(planned().filter(({ value }) => value !== '')).toEqual([]);
  });

  then('the planned variables should include the POC backends', (table: { name: string }[]) => {
    const names = planned().map(({ key }) => key);
    expect(table.map(({ name }) => name).filter((name) => !names.includes(name))).toEqual([]);
  });

  then(/^every active line in "(.*)" should be preceded by its purpose, required, default, example and secret notes$/, () => {
    const missing: string[] = [];
    exampleLines.forEach((line, index) => {
      const key = ACTIVE.exec(line)?.[1];
      if (!key) return;
      // The comment block right above the assignment.
      let start = index;
      while (start > 0 && (exampleLines[start - 1] ?? '').startsWith('#')) start -= 1;
      const notes = exampleLines.slice(start, index).join('\n');
      for (const label of ['Required:', 'Default:', 'Example:', 'Secret:']) {
        if (!notes.includes(label)) missing.push(`${key} lacks "${label}"`);
      }
      if (!notes.includes(`# ${key}`)) missing.push(`${key} lacks its heading`);
    });
    expect(missing).toEqual([]);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'env-docs.feature'))], [steps]);
