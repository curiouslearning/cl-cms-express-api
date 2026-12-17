import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FileCoverageData, Range } from 'istanbul-lib-coverage';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { repoRoot } from '@test/support/bash';
import { featurePath } from '@test/support/test-app';
import {
  COVERAGE_METRICS,
  dbCoverageThreshold,
  mergeCoverageReports,
  type CoverageMetric,
  type MergeResult,
} from '../../../../scripts/coverage-merge';

const line = (n: number): Range => ({ start: { line: n, column: 0 }, end: { line: n, column: 10 } });

/** A file of two statements (lines 1 and 2), one function (on line 1, run when statement 1 is) and one branch. */
function fileCoverage(file: string, covered: number[], paths: number[]): FileCoverageData {
  return {
    path: file,
    statementMap: { '0': line(1), '1': line(2) },
    s: { '0': covered.includes(1) ? 1 : 0, '1': covered.includes(2) ? 1 : 0 },
    fnMap: { '0': { name: 'f', decl: line(1), loc: line(1), line: 1 } },
    f: { '0': covered.includes(1) ? 1 : 0 },
    branchMap: { '0': { loc: line(1), type: 'if', locations: [line(1), line(1)], line: 1 } },
    b: { '0': paths },
  };
}

const numbers = (list: string): number[] => list.split(',').map((value) => Number(value.trim()));
const quoted = (list: string): string[] => [...list.matchAll(/"([^"]+)"/g)].map((match) => match[1] as string);

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let dir: string;
  let reports = 0;
  let result: MergeResult | undefined;
  let refusal: string | undefined;
  let run: { status: number | null; output: string } | undefined;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'coverage-merge-'));
    reports = 0;
    result = undefined;
    refusal = undefined;
    run = undefined;
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  /** Writes the next shard's report, in its own folder as actions/download-artifact lays them out. */
  const writeShardReport = (file: string, coverage: FileCoverageData): void => {
    reports += 1;
    const folder = path.join(dir, `test-db-coverage-${String(reports)}`);
    mkdirSync(folder);
    writeFileSync(path.join(folder, 'coverage-final.json'), JSON.stringify({ [file]: coverage }));
  };

  given(/^a shard report where "(.*)" was never loaded$/, (file: string) => {
    // What Jest's collectCoverageFrom reports for a file no test of the shard imported: the same maps, every count 0.
    writeShardReport(file, fileCoverage(file, [], [0, 0]));
  });

  given(
    /^a shard report where "(.*)" covers statements "(.*)" and branch paths "(.*)"$/,
    (file: string, statements: string, paths: string) => {
      writeShardReport(file, fileCoverage(file, numbers(statements), numbers(paths)));
    },
  );

  and('the merged report of an earlier merge in the folder', () => {
    // Where scripts/merge-db-coverage.ts writes it: <dir>/merged/coverage-final.json.
    mkdirSync(path.join(dir, 'merged'));
    writeFileSync(
      path.join(dir, 'merged', 'coverage-final.json'),
      JSON.stringify({ 'src/b.ts': fileCoverage('src/b.ts', [], [0, 0]) }),
    );
  });

  const merge = (expected: number, threshold: number): void => {
    const at = threshold;
    try {
      result = mergeCoverageReports(dir, expected, { branches: at, functions: at, lines: at, statements: at });
    } catch (error: unknown) {
      refusal = error instanceof Error ? error.message : String(error);
    }
  };

  when(/^the (\d+) reports? (?:is|are) merged against a threshold of (\d+)$/, (expected: string, threshold: string) => {
    merge(Number(expected), Number(threshold));
  });

  when(/^the reports are merged expecting (\d+) against a threshold of (\d+)$/, (expected: string, threshold: string) => {
    merge(Number(expected), Number(threshold));
  });

  const merged = (): MergeResult => {
    expect(refusal).toBeUndefined();
    expect(result).toBeDefined();
    return result as MergeResult;
  };

  then(/^the merged totals should be (\d+)% for (.*)$/, (pct: string, list: string) => {
    const totals = merged().totals;
    expect(Object.fromEntries(quoted(list).map((metric) => [metric, totals[metric as CoverageMetric]]))).toEqual(
      Object.fromEntries(quoted(list).map((metric) => [metric, Number(pct)])),
    );
  });

  and(/^the merged total for "(.*)" should be (\d+)%$/, (metric: string, pct: string) => {
    expect(merged().totals[metric as CoverageMetric]).toBe(Number(pct));
  });

  then('the merge should pass', () => {
    expect(merged().below).toEqual([]);
  });

  then(/^the merge should fail naming (.*)$/, (list: string) => {
    expect(merged().below).toEqual(quoted(list));
  });

  then(/^the merge should be refused with "(.*)"$/, (message: string) => {
    expect(result).toBeUndefined();
    expect(refusal).toContain(message);
  });

  then(/^the merge threshold should be (\d+)% for (.*)$/, (pct: string, list: string) => {
    expect(quoted(list)).toEqual([...COVERAGE_METRICS]);
    expect(dbCoverageThreshold()).toEqual(Object.fromEntries(COVERAGE_METRICS.map((metric) => [metric, Number(pct)])));
  });

  when(/^"npm run test:db:merge-coverage" is run on the folder with the count "(.*)"$/, (count: string) => {
    // The entry itself, as the npm script runs it (tsx), so its argument checks and the file it writes are covered.
    const args = count === '(none)' ? [dir] : [dir, count];
    const tsx = require.resolve('tsx/cli', { paths: [repoRoot] });
    const result = spawnSync(process.execPath, [tsx, 'scripts/merge-db-coverage.ts', ...args], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 60_000,
    });
    if (result.error) throw result.error;
    run = { status: result.status, output: `${result.stdout}${result.stderr}` };
  });

  then(/^it should exit (\d+) printing "(.*)"$/, (status: string, text: string) => {
    expect(run).toMatchObject({ status: Number(status), output: expect.stringContaining(text) as unknown });
  });

  const mergedReport = (): string => path.join(dir, 'merged', 'coverage-final.json');

  and('it should write no merged report', () => {
    expect(existsSync(mergedReport())).toBe(false);
  });

  and(/^it should write the merged report of "(.*)"$/, (file: string) => {
    expect(Object.keys(JSON.parse(readFileSync(mergedReport(), 'utf8')) as Record<string, unknown>)).toEqual([file]);
  });

  const scripts = (): Record<string, string> =>
    (JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as { scripts: Record<string, string> })
      .scripts;

  then(/^the "(.*)" script should be "(.*)"$/, (name: string, command: string) => {
    expect(scripts()[name]).toBe(command);
  });

  and(/^the "(.*)" script should run "(.*)"$/, (name: string, file: string) => {
    expect(scripts()[name]).toContain(file);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'coverage-merge.service.feature'))], [steps]);
