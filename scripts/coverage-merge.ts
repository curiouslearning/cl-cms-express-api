// The coverage merge behind `npm run test:db:merge-coverage` (Git Issue #131): CI runs the Postgres suite as four
// Jest shards with the threshold off; this merges their reports and applies jest.db.config.ts's global threshold to
// the whole suite. The entry is scripts/merge-db-coverage.ts.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import libCoverage, { type CoverageMap, type CoverageMapData } from 'istanbul-lib-coverage';
import dbConfig from '../jest.db.config';

export const COVERAGE_METRICS = ['branches', 'functions', 'lines', 'statements'] as const;
export type CoverageMetric = (typeof COVERAGE_METRICS)[number];
export type CoverageTotals = Record<CoverageMetric, number>;

export interface MergeResult {
  map: CoverageMap;
  /** Percentages, as Jest computes them for its threshold. */
  totals: CoverageTotals;
  /** The metrics whose total is below the threshold, in COVERAGE_METRICS order. */
  below: CoverageMetric[];
}

/** jest.db.config.ts's `coverageThreshold.global`: the one place the figure is written. */
export function dbCoverageThreshold(): CoverageTotals {
  const global = dbConfig.coverageThreshold?.global ?? {};
  return Object.fromEntries(
    COVERAGE_METRICS.map((metric) => {
      const value = global[metric];
      if (typeof value !== 'number') throw new Error(`jest.db.config.ts sets no global ${metric} threshold`);
      return [metric, value];
    }),
  ) as CoverageTotals;
}

/** The folder under the reports' folder where scripts/merge-db-coverage.ts writes the merged report. */
export const MERGED_FOLDER = 'merged';

/** Every `coverage-final.json` under `dir`, sorted; an earlier merge's report (in MERGED_FOLDER) is not a shard. */
export function findCoverageReports(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((entry) => path.basename(entry) === 'coverage-final.json')
    .filter((entry) => entry.split(path.sep)[0] !== MERGED_FOLDER)
    .map((entry) => path.join(dir, entry))
    .sort();
}

/** Merges the reports under `dir`, refusing any count but `expected`, and compares the totals with `threshold`. */
export function mergeCoverageReports(dir: string, expected: number, threshold: CoverageTotals): MergeResult {
  const reports = findCoverageReports(dir);
  if (reports.length !== expected) {
    throw new Error(`expected ${String(expected)} coverage reports, found ${String(reports.length)} under ${dir}`);
  }
  const map = libCoverage.createCoverageMap({});
  for (const report of reports) map.merge(JSON.parse(readFileSync(report, 'utf8')) as CoverageMapData);
  const summary = map.getCoverageSummary();
  const totals = Object.fromEntries(COVERAGE_METRICS.map((metric) => [metric, summary[metric].pct])) as CoverageTotals;
  return { map, totals, below: COVERAGE_METRICS.filter((metric) => totals[metric] < threshold[metric]) };
}
