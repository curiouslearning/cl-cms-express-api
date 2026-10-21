// Entry for `npm run db:migrate`, `db:seed`, `db:reset` (spec 008) and `db:seed:ftm` (spec 009). The work is in src/shared/db/cli.ts.
import { loadDatabaseConfig } from '@/config/env';
import { runDbCommand } from '@/shared/db/cli';
import { describeDatabaseError } from '@/shared/db/startup';
import { loadEnvFile } from '@/shared/runtime/env-file';

loadEnvFile(process.env['ENV_FILE'] ?? '.env');
const command = process.argv[2] ?? '';

try {
  console.log(await runDbCommand(command, { source: process.env }));
} catch (error: unknown) {
  // A database error gets the same one-line hint as the server's start-up; anything else keeps its message.
  // The target (DATABASE_URL or the Cloud SQL instance), when the settings are valid; never a password.
  let target: ReturnType<typeof loadDatabaseConfig> | undefined;
  try {
    target = loadDatabaseConfig(process.env);
  } catch {
    target = undefined;
  }
  const hasCode = typeof error === 'object' && error !== null && ('code' in error || 'cause' in error);
  const message =
    target && hasCode ? describeDatabaseError(error, target) : error instanceof Error ? error.message : String(error);
  console.error(`db:${command}: failed: ${message}`);
  process.exitCode = 1;
}
