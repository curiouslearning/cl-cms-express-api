import { sql } from 'drizzle-orm';
import type { Database } from './client';

/**
 * A deployed database carries its deployment name (spec 015 T004) in a one-row table of its own schema,
 * `cms_deployment.marker`, written by `db:migrate` and at start-up when CMS_DEPLOYMENT is set. `db:seed`, `db:reset`
 * and `db:seed:ftm` refuse a marked database however it is reached (an SSH tunnel makes the VM's database look local).
 *
 * Not `ALTER DATABASE … SET cms.deployment`: Postgres 15+ lets only superusers set custom settings that way. The table
 * needs only the owner's rights, lives outside the `public` and `drizzle` schemas that `db:reset` drops, is not part of
 * the drizzle schema, and survives a dump and restore.
 */
export const DEPLOYMENT_SCHEMA = 'cms_deployment';

/**
 * A deployment name is a safe token (spec 016 T015): it is printed on its own `deployment:` line by `db status` and
 * compared by the deploy script, so a lower-case letter, then up to 31 lower-case letters, digits or "-". `none` is
 * what `status` prints for an unmarked database, so it is never a name.
 */
export const DEPLOYMENT_NAME = /^[a-z][a-z0-9-]{0,31}$/;

/** Why `value` cannot be CMS_DEPLOYMENT (a sentence naming the variable), or undefined when it can. */
export function deploymentNameProblem(value: string): string | undefined {
  const shown = JSON.stringify(value);
  if (value !== value.trim()) return `CMS_DEPLOYMENT must not have surrounding whitespace (got ${shown})`;
  if (value === 'none') return 'CMS_DEPLOYMENT must not be "none" (db status prints "none" for an unmarked database)';
  if (!DEPLOYMENT_NAME.test(value)) {
    return `CMS_DEPLOYMENT must be a lower-case letter, then up to 31 lower-case letters, digits or "-" (got ${shown})`;
  }
  return undefined;
}

/** The deployment the database is marked with, or null (no marker, or no table yet). */
export async function deploymentOf(db: Pick<Database, 'execute'>): Promise<string | null> {
  // Two queries: a statement naming a table that does not exist fails when parsed, whatever its CASE says.
  const exists = await db.execute<{ found: boolean }>(sql`select to_regclass('cms_deployment.marker') is not null as found`);
  if (exists.rows[0]?.found !== true) return null;
  const result = await db.execute<{ deployment: string }>(sql`select deployment from cms_deployment.marker limit 1`);
  return result.rows[0]?.deployment ?? null;
}

/**
 * Marks the database as belonging to `deployment`; marking again replaces the name. `db:migrate` and the API's start-up
 * can mark at the same moment: concurrent `create … if not exists` race in the catalog (a duplicate-key error on
 * `pg_namespace`), so the whole mark runs in one transaction behind a transaction-scoped advisory lock, and the second
 * caller finds the schema and table already there.
 */
export async function markDeployment(db: Database, deployment: string): Promise<void> {
  const problem = deploymentNameProblem(deployment);
  if (problem !== undefined) throw new Error(`${problem}; the database was not marked`);
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('cms_deployment.marker'))`);
    await tx.execute(sql`create schema if not exists cms_deployment`);
    await tx.execute(sql`create table if not exists cms_deployment.marker (
      id boolean primary key default true check (id),
      deployment text not null,
      marked_at timestamptz not null default now()
    )`);
    await tx.execute(sql`insert into cms_deployment.marker (id, deployment) values (true, ${deployment})
      on conflict (id) do update set deployment = excluded.deployment, marked_at = now()`);
  });
}
