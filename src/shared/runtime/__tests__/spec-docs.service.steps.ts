import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { repoRoot } from '@test/support/bash';
import { featurePath } from '@test/support/test-app';
import { GIT_MISSING, specDocsConfig, stepFileRuns } from '../../../../scripts/spec-docs.config';
import {
  SpecDocsError,
  changeLog,
  check,
  countedValues,
  fileSystem,
  filesMatching,
  stamp,
  type RepoReader,
} from '../../../../scripts/spec-docs';

/** Gherkin keeps `\"` inside a quoted step argument as written. */
const unescape = (text: string): string => text.replace(/\\"/g, '"');

const DOCS = ['PRD', 'DEVSPEC', 'UISPEC', 'TESTSPEC'] as const;
const STATUS: Record<(typeof DOCS)[number], string> = { PRD: 'v0.22', DEVSPEC: 'v0.34', UISPEC: 'v0.1', TESTSPEC: 'v0.36' };
const TRACE: Record<(typeof DOCS)[number], string> = {
  PRD: 'DEVSPEC v0.34 · UISPEC v0.1 · TESTSPEC v0.36',
  DEVSPEC: 'PRD v0.22 (R-01…R-53) · UISPEC v0.1 · TESTSPEC v0.36',
  UISPEC: 'PRD v0.22 · DEVSPEC v0.34 · TESTSPEC v0.36',
  TESTSPEC: 'PRD v0.22 (R-01…R-53) · DEVSPEC v0.34 · UISPEC v0.1',
};

/** A spec document as the repository's are laid out: title, Status, Trace targets, sections, a numbered change log. */
function documentText(name: (typeof DOCS)[number], counts: Map<string, string>): string {
  const table =
    name === 'TESTSPEC'
      ? ['| Item | Value |', '|---|---|', ...[...counts].map(([label, value]) => `| ${label} | ${value} |`), '']
      : [];
  const after = name === 'TESTSPEC' ? ['', '## 45. A section after the change log', '', 'R-53 is checked here.', ''] : [];
  const sections =
    name === 'TESTSPEC'
      ? [
          '## 3. Feature files · 2 scenarios [auto]',
          '',
          '| File | Scenarios | Runs in |',
          '|---|---|---|',
          '| `a.api.feature` | 2 (1 outline) | test |',
          '',
          '## 4. More feature files · 1 scenario [auto]',
          '',
          '| File | Scenarios | Runs in |',
          '|---|---|---|',
          '| `a.service.feature` | 1 | test |',
          '',
          '## 42. Current pass count [auto]',
          '',
          '**An earlier run, 2026-12-17.** All pass.',
          '',
        ]
      : [];
  return [
    `# ${name} — Test`,
    '',
    `**Status:** ${STATUS[name]} (first draft) · **Last updated:** 2026-12-07`,
    `**Trace targets:** ${TRACE[name]}`,
    '',
    '## 1. Summary',
    '',
    ...table,
    'R-01 to R-53 are defined in the PRD; section 34 describes CI.',
    '',
    '## 2. Details',
    '',
    'Section 2 says nothing yet.',
    '',
    ...sections,
    `## ${name === 'TESTSPEC' ? '44' : '9'}. Change log`,
    '',
    '- 2026-12-07 — A Person — First draft.',
    '- 2026-12-17 — A Person — The last line before.',
    ...after,
  ].join('\n');
}

function writeFile(root: string, file: string, text: string): void {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), text);
}

/** A small repository: two feature files (3 scenario lines, 1 outline), three step files, two MCP tools, stamped. */
function buildRepository(root: string): void {
  writeFile(root, 'src/a/__tests__/a.api.feature', 'Feature: A\n  Scenario: one\n  Scenario Outline: two\n');
  writeFile(root, 'src/a/__tests__/a.service.feature', 'Feature: A service\n  Scenario: three\n');
  for (const steps of ['a.api.steps.ts', 'a.service.steps.ts', 'a.repository.db.steps.ts']) {
    writeFile(root, `src/a/__tests__/${steps}`, '// steps\n');
  }
  writeFile(root, 'docs/mcp-tools.md', '# MCP tools\n\n### `a_get`\n\n### `a_set`\n');
  const counts = countedValues(fileSystem(root), specDocsConfig);
  for (const name of DOCS) writeFile(root, `docs/specs/${name}.md`, documentText(name, counts));
}

/** Git with no user or system settings, so the scenarios run the same on every machine. */
const GIT_ENV = {
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.invalid',
};

/** The environment of git and of the entry; a scenario may take git off its PATH. */
let gitEnv: NodeJS.ProcessEnv = { ...process.env, ...GIT_ENV };

/** Runs git; without git on the PATH (the slim gate image), stops with what to do instead of a bare ENOENT. */
function runGit(cwd: string, args: readonly string[]): SpawnSyncReturns<string> {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: gitEnv });
  if ((result.error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') throw new Error(GIT_MISSING);
  if (result.error) throw result.error;
  return result;
}

function gitIn(cwd: string, args: readonly string[]): string {
  const result = runGit(cwd, args);
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout;
}

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let root: string;
  let repo: RepoReader;
  let before: Map<string, string>;
  let run: { status: number | null; output: string } | undefined;
  let merges: SpawnSyncReturns<string>[];

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'spec-docs-'));
    repo = fileSystem(root);
    run = undefined;
    merges = [];
    gitEnv = { ...process.env, ...GIT_ENV };
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const read = (file: string): string => readFileSync(path.join(root, file), 'utf8');
  const documents = (): Map<string, string> => new Map(DOCS.map((name) => [name, read(`docs/specs/${name}.md`)]));

  const applyStamp = (date: string): void => {
    const result = stamp(repo, specDocsConfig, date);
    for (const [file, text] of result.writes) writeFileSync(path.join(root, file), text);
    for (const file of result.removes) rmSync(path.join(root, file));
  };

  const refusal = (date: string): string => {
    try {
      stamp(repo, specDocsConfig, date);
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(SpecDocsError);
      return (error as SpecDocsError).message;
    }
    throw new Error('the stamp was not refused');
  };

  given(/^a repository with 2 feature files, 3 step files and 2 MCP tools, stamped$/, () => {
    buildRepository(root);
  });

  given(/^the TESTSPEC row "(.*)" says "(.*)"$/, (label: string, value: string) => {
    const file = 'docs/specs/TESTSPEC.md';
    writeFileSync(
      path.join(root, file),
      read(file).replace(new RegExp(`^\\| ${label} \\| .* \\|$`, 'm'), `| ${label} | ${value} |`),
    );
  });

  given(/^the TESTSPEC has no row "(.*)"$/, (label: string) => {
    const file = 'docs/specs/TESTSPEC.md';
    writeFileSync(path.join(root, file), read(file).replace(new RegExp(`^\\| ${label} \\| .* \\|\\n`, 'm'), ''));
  });

  given(/^a feature file "(.*)" with (\d+) scenarios( and a row in section 3)?$/, (file: string, count: string, row?: string) => {
    writeFile(root, file, `Feature: B\n${'  Scenario: b\n'.repeat(Number(count))}`);
    if (row) addRow('3', file);
  });

  given(/^a feature file "(.*)" with a row in section 3 and the text:$/, (file: string, text: string) => {
    writeFile(root, file, `${text}\n`);
    addRow('3', file);
  });

  /** A row for `name` at the end of the TESTSPEC's section table, its count left to the stamp ("0"). */
  const addRow = (section: string, name: string): void => {
    const file = 'docs/specs/TESTSPEC.md';
    const lines = read(file).split('\n');
    const heading = lines.findIndex((line) => line.startsWith(`## ${section}. `));
    let at = heading + 1;
    while (at < lines.length && !lines[at]?.startsWith('| `')) at += 1;
    while (lines[at]?.startsWith('| `')) at += 1;
    lines.splice(at, 0, `| \`${name}\` | 0 | test |`);
    writeFileSync(path.join(root, file), lines.join('\n'));
  };

  given(/^the TESTSPEC's row for "(.*)" counts "(.*)"$/, (name: string, value: string) => {
    const file = 'docs/specs/TESTSPEC.md';
    writeFileSync(path.join(root, file), read(file).replace(new RegExp(`^(\\| \`${name}\` \\| )[^|]*( \\|)`, 'm'), `$1${value}$2`));
  });

  given(/^the TESTSPEC's heading of section (\d+) counts (\d+) scenarios$/, (section: string, count: string) => {
    const file = 'docs/specs/TESTSPEC.md';
    writeFileSync(path.join(root, file), read(file).replace(new RegExp(`^(## ${section}\\. .*· )\\d+`, 'm'), `$1${count}`));
  });

  given(/^the TESTSPEC's section (\d+) has a row for "(.*)"$/, (section: string, name: string) => {
    addRow(section, name);
  });

  then(/^section 42 of "(.*)" should begin with:$/, (file: string, text: string) => {
    const doc = read(file);
    const heading = /^## 42\. .*$/m.exec(doc);
    expect(heading).not.toBeNull();
    expect(doc.slice((heading?.index ?? 0) + (heading?.[0].length ?? 0)).startsWith(`\n\n${text}\n`)).toBe(true);
  });

  given(/^a fragment "(.*)" with "(.*)"$/, (name: string, line: string) => {
    writeFile(root, `docs/specs/changes/${name}`, line === '' ? '' : `${line}\n`);
  });

  given(/^"(.*)" has CRLF line endings$/, (file: string) => {
    writeFileSync(path.join(root, file), read(file).replace(/\n/g, '\r\n'));
  });

  given(/^a fragment "(.*)" with CRLF line endings and the line "(.*)"$/, (name: string, line: string) => {
    writeFile(root, `docs/specs/changes/${name}`, `${line}\r\n`);
  });

  given(/^a fragment "(.*)" with:$/, (name: string, text: string) => {
    writeFile(root, `docs/specs/changes/${name}`, `${text}\n`);
  });

  given(/^"(.*)" is at "(.*)"$/, (file: string, version: string) => {
    writeFileSync(path.join(root, file), read(file).replace(/^(\*\*Status:\*\* )v\d+\.\d+/m, `$1${version}`));
  });

  given(/^"(.*)" has the Status line "(.*)"$/, (file: string, line: string) => {
    writeFileSync(path.join(root, file), read(file).replace(/^\*\*Status:\*\* .*$/m, line));
  });

  when(/^the repository is stamped on "(.*)"$/, (date: string) => {
    before = documents();
    applyStamp(date);
  });

  then('the counted values should be:', (rows: { row: string; value: string }[]) => {
    expect([...countedValues(repo, specDocsConfig)]).toEqual(rows.map(({ row, value }) => [row, value]));
  });

  then('the check should pass', () => {
    expect(check(repo, specDocsConfig)).toEqual([]);
  });

  then(/^the check should fail with "(.*)"$/, (problem: string) => {
    expect(check(repo, specDocsConfig).join('\n')).toContain(unescape(problem));
  });

  and(/^stamping on "(.*)" should be refused with "(.*)"$/, (date: string, problem: string) => {
    const files = documents();
    expect(refusal(date)).toContain(unescape(problem));
    expect(documents()).toEqual(files);
  });

  and(/^"(.*)" should (?:still )?be at "(.*)"$/, (file: string, version: string) => {
    expect(read(file)).toMatch(new RegExp(`^\\*\\*Status:\\*\\* ${version.replace('.', '\\.')} `, 'm'));
  });

  then(/^"(.*)" should have the line "(.*)"$/, (file: string, line: string) => {
    expect(read(file).split('\n')).toContain(line);
  });

  and(/^the change log of "(.*)" should end with:$/, (file: string, lines: string) => {
    expect((changeLog(read(file)) ?? '').trimEnd().endsWith(lines)).toBe(true);
  });

  and(/^the change log of "(.*)" should be followed by "(.*)"$/, (file: string, heading: string) => {
    const text = read(file);
    expect(text.indexOf(heading)).toBe(text.indexOf(changeLog(text) ?? '') + (changeLog(text) ?? '').length);
  });

  and(/^only "(.*)" should have changed$/, (file: string) => {
    const now = documents();
    expect([...now].filter(([name, text]) => before.get(name) !== text).map(([name]) => `docs/specs/${name}.md`)).toEqual([
      file,
    ]);
  });

  and('no fragment should be left', () => {
    expect(repo.list('docs/specs/changes')).toEqual([]);
  });

  then(/^stamping again on "(.*)" should change nothing$/, (date: string) => {
    const result = stamp(repo, specDocsConfig, date);
    expect([...result.writes.keys()]).toEqual([]);
    expect(result.removes).toEqual([]);
  });

  then('every other line of the documents should be unchanged', () => {
    const owned =
      /^(\*\*Status:\*\* |\*\*Trace targets:\*\* |\| (Feature files|Scenario lines|Step files|MCP tools) \||\| `[^`]+\.feature` \||## \d+\. .*· \d+ scenarios)/;
    for (const [name, text] of documents()) {
      const now = new Set(text.split('\n'));
      const gone = (before.get(name) ?? '').split('\n').filter((line) => !now.has(line));
      expect(gone.filter((line) => !owned.test(line))).toEqual([]);
    }
  });

  then(
    /^the step files this repository's settings count for "npm test" and "npm run test:db" should be those Jest lists$/,
    () => {
      const jest = require.resolve('jest/bin/jest', { paths: [repoRoot] });
      const listed = (config: string): string[] => {
        const result = spawnSync(process.execPath, [jest, '--config', config, '--listTests'], {
          cwd: repoRoot,
          encoding: 'utf8',
          timeout: 60_000,
        });
        if (result.error) throw result.error;
        return result.stdout
          .split('\n')
          .filter((line) => line.trim() !== '')
          .map((file) => path.relative(repoRoot, file).split(path.sep).join('/'))
          .sort();
      };
      const stepFiles = filesMatching(fileSystem(repoRoot), ['src', 'test'], /\.steps\.ts$/);
      expect(stepFiles.filter(stepFileRuns.npmTest).sort()).toEqual(listed('jest.config.ts'));
      expect(stepFiles.filter(stepFileRuns.testDb).sort()).toEqual(listed('jest.db.config.ts'));
      expect(existsSync(path.join(repoRoot, 'docs/mcp-tools.md'))).toBe(true);
    },
  );

  /** The entry itself, as the npm scripts run it (tsx), from the temporary repository's root. */
  const runEntry = (args: string, env: NodeJS.ProcessEnv = {}): void => {
    const tsx = require.resolve('tsx/cli', { paths: [repoRoot] });
    const result = spawnSync(
      process.execPath,
      [tsx, path.join(repoRoot, 'scripts/specs.ts'), ...(args === '(none)' ? [] : args.split(' '))],
      { cwd: root, encoding: 'utf8', timeout: 60_000, env: { ...gitEnv, ...env } },
    );
    if (result.error) throw result.error;
    run = { status: result.status, output: `${result.stdout}${result.stderr}` };
  };

  when(/^"npm run specs" is run with "([^"]*)"$/, (args: string) => {
    runEntry(args);
  });

  when(/^"npm run specs" is run with "([^"]*)" in the time zone "(.*)"$/, (args: string, zone: string) => {
    runEntry(args, { TZ: zone });
  });

  then(/^"(.*)" should be dated today in UTC$/, (file: string) => {
    expect(run).toMatchObject({ status: 0 });
    expect(read(file)).toContain(`**Last updated:** ${new Date().toISOString().slice(0, 10)}\n`);
  });

  then(/^it should exit (\d+) printing "(.*)"$/, (status: string, text: string) => {
    expect(run).toMatchObject({ status: Number(status), output: expect.stringContaining(unescape(text)) as unknown });
  });

  and(/^it should have printed "(.*)"$/, (text: string) => {
    expect(run?.output).toContain(unescape(text));
  });

  and(/^the fragment "(.*)" should still be there$/, (name: string) => {
    expect(existsSync(path.join(root, 'docs/specs/changes', name))).toBe(true);
  });

  given(/^the repository is committed in git as "(.*)"$/, (branch: string) => {
    gitIn(root, ['init', '-q', '-b', branch]);
    gitIn(root, ['add', '-A']);
    gitIn(root, ['commit', '-q', '-m', 'base']);
  });

  const onBranch = (): void => {
    if (gitIn(root, ['rev-parse', '--abbrev-ref', 'HEAD']).trim() !== 'work') gitIn(root, ['checkout', '-q', '-b', 'work']);
  };

  and(/^on a branch, "(.*)" is at "(.*)"$/, (file: string, version: string) => {
    onBranch();
    writeFileSync(path.join(root, file), read(file).replace(/^(\*\*Status:\*\* )v\d+\.\d+/m, `$1${version}`));
  });

  and(/^on a branch, "(.*)" has the Status line "(.*)"$/, (file: string, line: string) => {
    onBranch();
    writeFileSync(path.join(root, file), read(file).replace(/^\*\*Status:\*\* .*$/m, line));
  });

  and(/^on a branch, "(.*)" has the change-log line "(.*)"$/, (file: string, line: string) => {
    onBranch();
    writeFileSync(path.join(root, file), `${read(file).trimEnd()}\n${line}\n`);
  });

  given(
    /^branch "(.*)" from "(.*)" changes section (\d) of the DEVSPEC and the TESTSPEC, adds a feature file with its row in section (\d) and fragments, a section 42 entry among them$/,
    (branch: string, from: string, section: string, table: string) => {
      const issue = branch.split('-')[0] ?? '';
      gitIn(root, ['checkout', '-q', '-b', branch, from]);
      const line = section === '1' ? 'R-01 to R-53 are defined in the PRD; section 34 describes CI.' : 'Section 2 says nothing yet.';
      for (const name of ['DEVSPEC', 'TESTSPEC']) {
        const file = `docs/specs/${name}.md`;
        writeFileSync(path.join(root, file), read(file).replace(line, `Section ${section} was changed by issue ${issue}.`));
        writeFile(root, `docs/specs/changes/${issue}-${name.toLowerCase()}.md`, `- A Person — Issue ${issue} changes section ${section}.\n`);
      }
      writeFile(root, `src/b${issue}/__tests__/b.service.feature`, 'Feature: B\n  Scenario: b\n');
      addRow(table, `src/b${issue}/__tests__/b.service.feature`);
      writeFile(root, `docs/specs/changes/${issue}-testspec-42.md`, `**The full gates of issue ${issue}.** All pass.\n`);
      gitIn(root, ['add', '-A']);
      gitIn(root, ['commit', '-q', '-m', `issue ${issue}`]);
    },
  );

  when(/^"(.*)" merges "(.*)", is stamped on "(.*)" and merges into "(.*)"$/, (branch: string, base: string, date: string) => {
    // As the rules say: merge the base into the branch, stamp in the branch's last commit, then a merge commit.
    gitIn(root, ['checkout', '-q', branch]);
    merges.push(runGit(root, ['merge', '-q', '--no-edit', base]));
    applyStamp(date);
    gitIn(root, ['add', '-A']);
    gitIn(root, ['commit', '-q', '-m', `stamp ${branch}`]);
    gitIn(root, ['checkout', '-q', base]);
    merges.push(runGit(root, ['merge', '-q', '--no-ff', '--no-edit', branch]));
  });

  then('no merge should have had a conflict', () => {
    // Git may print "Auto-merging <file>" (a clean three-way merge of a file both sides changed); never "CONFLICT".
    expect(merges).toHaveLength(4);
    expect(merges.map((merge) => [merge.status, /CONFLICT/.test(`${merge.stdout}${merge.stderr}`)])).toEqual(
      merges.map(() => [0, false]),
    );
    expect(gitIn(root, ['status', '--porcelain'])).toBe('');
  });

  and(/^on "(.*)", "(.*)" should have the line "(.*)"$/, (branch: string, file: string, line: string) => {
    expect(gitIn(root, ['rev-parse', '--abbrev-ref', 'HEAD']).trim()).toBe(branch);
    expect(read(file).split('\n')).toContain(line);
  });

  const scripts = (): Record<string, string> =>
    (JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as { scripts: Record<string, string> })
      .scripts;

  given('git is not on the PATH', () => {
    const empty = path.join(root, '.no-git');
    mkdirSync(empty);
    gitEnv = { ...gitEnv, PATH: empty };
  });

  then(/^running git in a scenario should fail with "(.*)"$/, (message: string) => {
    expect(() => gitIn(root, ['--version'])).toThrow(message);
    expect(GIT_MISSING).toContain('env.README.md');
  });

  then(/^the "(.*)" script should be "(.*)"$/, (name: string, command: string) => {
    expect(scripts()[name]).toBe(command);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'spec-docs.service.feature'))], [steps]);
