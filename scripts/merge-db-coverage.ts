// Entry for `npm run test:db:merge-coverage -- <dir> <expected>` (Git Issue #131), run by CI's `test-db` job: merges
// the Postgres shards' coverage reports under <dir>, writes <dir>/merged/coverage-final.json and fails (exit 1) on a
// wrong report count or a total below jest.db.config.ts's threshold. The work is in scripts/coverage-merge.ts.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { COVERAGE_METRICS, MERGED_FOLDER, dbCoverageThreshold, mergeCoverageReports } from './coverage-merge';

const [dir = '', count = ''] = process.argv.slice(2);
const expected = Number(count);

if (dir === '' || !Number.isInteger(expected) || expected < 1) {
  console.error('usage: npm run test:db:merge-coverage -- <dir> <expected number of reports>');
  process.exitCode = 1;
} else {
  try {
    const threshold = dbCoverageThreshold();
    const result = mergeCoverageReports(dir, expected, threshold);
    mkdirSync(path.join(dir, MERGED_FOLDER), { recursive: true });
    writeFileSync(path.join(dir, MERGED_FOLDER, 'coverage-final.json'), JSON.stringify(result.map.toJSON()));
    for (const metric of COVERAGE_METRICS) {
      console.log(`${metric}: ${String(result.totals[metric])}% (threshold ${String(threshold[metric])}%)`);
    }
    for (const metric of result.below) {
      console.error(`Coverage threshold for ${metric} (${String(threshold[metric])}%) not met: ${String(result.totals[metric])}%`);
    }
    if (result.below.length > 0) process.exitCode = 1;
  } catch (error: unknown) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
