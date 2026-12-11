// Entry for `npm run db:migrate`, `db:seed`, `db:reset` (spec 008), `db:seed:ftm` (spec 009), `db:register-library` (spec 019), `db:backfill-packs` (spec 034), `db:status` and
// `db:rollback` (spec 016), `db:copy-export`, `db:copy-load` and `db:copy-verify` (spec 084). The work is in src/shared/db/cli.ts; exit codes in src/shared/db/exit-codes.ts.
import { describeFailure, runDbCommand } from '@/shared/db/cli';
import { loadEnvFile } from '@/shared/runtime/env-file';

loadEnvFile(process.env['ENV_FILE'] ?? '.env');
const [command = '', ...args] = process.argv.slice(2);

try {
  console.log(await runDbCommand(command, { source: process.env, args }));
} catch (error: unknown) {
  // One line, never a password: a refusal (2–6) keeps its reason, a database error gets the start-up hint.
  const failure = describeFailure(command, error, process.env);
  if (failure.stdout !== undefined) console.log(failure.stdout);
  console.error(failure.line);
  process.exitCode = failure.exitCode;
}
