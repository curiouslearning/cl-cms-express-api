// Alias-free on purpose: the `test:db` global setup imports it without Jest's moduleNameMapper.

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

const parse = (url: string): URL | undefined => {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'postgres:' || parsed.protocol === 'postgresql:' ? parsed : undefined;
  } catch {
    return undefined;
  }
};

/**
 * True when `url` is a Postgres URL on this machine. A `host` query parameter (the Cloud SQL socket form,
 * `?host=/cloudsql/...`) overrides the URL's host, so it is never local.
 */
export function isLocalDatabaseUrl(url: string): boolean {
  const parsed = parse(url);
  return parsed !== undefined && !parsed.searchParams.has('host') && LOCAL_HOSTS.has(parsed.hostname);
}

/** "database cms on localhost:5432": names the target without credentials. */
export function describeDatabaseUrl(url: string): string {
  const parsed = parse(url);
  if (!parsed) return 'an unparseable database URL';
  const name = decodeURIComponent(parsed.pathname.slice(1)) || '(default)';
  const host = parsed.searchParams.get('host') ?? `${parsed.hostname || '(default host)'}:${parsed.port || '5432'}`;
  return `database ${name} on ${host}`;
}

/** The part of a database configuration that names its target (structural: this file stays alias-free). */
export type DatabaseTarget = { url: string; passwordFile?: string | undefined } | { cloudSql: { instanceConnectionName: string; user: string; database: string } };

/** "database cms on localhost:5432" or "database cms on Cloud SQL instance p:r:i as user@p.iam": no credentials. */
export function describeDatabase(target: DatabaseTarget | string): string {
  if (typeof target === 'string') return describeDatabaseUrl(target);
  if ('url' in target) return describeDatabaseUrl(target.url);
  const { database, instanceConnectionName, user } = target.cloudSql;
  return `database ${database} on Cloud SQL instance ${instanceConnectionName} as ${user}`;
}

/** What every refusal of a deployed or shared database adds (spec 013 policy). */
export const MIGRATIONS_ONLY = 'only db:migrate runs on a deployed or shared database';

/**
 * True when the URL's user is shaped like a Cloud SQL IAM user (an email, `…@…`, or a service account name ending in
 * `.iam`): the Auth Proxy with `--auto-iam-authn` makes a shared instance look local (127.0.0.1).
 */
export function hasCloudSqlIamUser(url: string): boolean {
  const user = decodeURIComponent(parse(url)?.username ?? '');
  return user.includes('@') || user.endsWith('.iam');
}

/**
 * Throws unless the target is a local URL with an ordinary user; a Cloud SQL target never is. This is the check before
 * connecting; `runDbCommand` also asks the database itself (`isCloudSqlDatabase`) before any write.
 */
export function assertLocalDatabase(target: DatabaseTarget, purpose: string): void {
  if ('url' in target) {
    if (hasCloudSqlIamUser(target.url)) {
      throw new Error(`${purpose} refuses a Cloud SQL IAM user (${describeDatabaseUrl(target.url)}): ${MIGRATIONS_ONLY}`);
    }
    assertLocalDatabaseUrl(target.url, purpose);
    return;
  }
  throw new Error(
    `${purpose} only runs against a local database (localhost, 127.0.0.1 or ::1); the settings point to ${describeDatabase(target)}; ${MIGRATIONS_ONLY}`,
  );
}

/** Throws unless `url` is local; `purpose` names the caller in the message (e.g. "db:seed"). */
export function assertLocalDatabaseUrl(url: string, purpose: string): void {
  if (isLocalDatabaseUrl(url)) return;
  throw new Error(
    `${purpose} only runs against a local database (localhost, 127.0.0.1 or ::1); DATABASE_URL points to ${describeDatabaseUrl(url)}`,
  );
}
