import { readFileSync } from 'node:fs';
import { z } from 'zod';
import type { FirebaseWebConfig } from '@/features/session';
import { DATA_SOURCES } from '@/shared/data/repositories';
import { CLOUD_SQL_IP_TYPES, type DatabaseConfig } from '@/shared/db/client';
import { deploymentNameProblem } from '@/shared/db/deployment';
import { DEFAULT_MIGRATE_LOCK_TIMEOUT_MS } from '@/shared/db/migrate';
import { LOG_LEVELS, type Logger } from '@/shared/http/logging';
import { OBJECT_STORE_DRIVERS, type ObjectStoreConfig } from '@/shared/storage/object-store-config';

const csv = z
  .string()
  .default('')
  .transform((value) =>
    value
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item.length > 0),
  );

const isHttpUrl = (value: string): boolean => {
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
};

const booleanFlag = z
  .enum(['true', 'false', '1', '0'])
  .default('false')
  .transform((value) => value === 'true' || value === '1');

const enabledFlag = z
  .enum(['true', 'false', '1', '0'])
  .default('true')
  .transform((value) => value === 'true' || value === '1');

const hasCredentials = (value: string): boolean => {
  const { username, password } = new URL(value);
  return username !== '' || password !== '';
};

const CONTENT_URL_RULE =
  'must be an absolute http(s) URL without query or fragment, e.g. https://storage.googleapis.com/<bucket>/';

/** The local driver's content folder (spec 027): fixed, next to the default OBJECT_STORE_DIR `data/objects`. */
export const CONTENT_STORE_DIR = 'data/content';

/** The AUTH_PROVIDER values the configuration accepts. */
export const CONFIG_AUTH_PROVIDERS = ['mock', 'firebase'] as const;

const envShape = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5713),
  /** Directory of the local object store (ZIPs, icons, phonics files); used when OBJECT_STORE_DRIVER=local. */
  OBJECT_STORE_DIR: z.string().min(1).default('data/objects'),
  /** Where files live: `local` (OBJECT_STORE_DIR) or `gcs` (the GCS_CMS_BUCKET bucket, Application Default Credentials). */
  OBJECT_STORE_DRIVER: z.enum(OBJECT_STORE_DRIVERS).default('local'),
  /** The CMS bucket; required when OBJECT_STORE_DRIVER=gcs. Empty means unset. */
  GCS_CMS_BUCKET: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value === '' ? undefined : value)),
  /**
   * The public content bucket (spec 027): v2 files, packs and icons the app reads without credentials. Required when
   * OBJECT_STORE_DRIVER=gcs, and never the uploads bucket. Set per environment by OpenTofu. Empty means unset.
   */
  GCS_CONTENT_BUCKET: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value === '' ? undefined : value)),
  /**
   * Where the content bucket is readable from outside, e.g. https://storage.googleapis.com/<bucket>/ (spec 027): the
   * base of public content links (base + key). Required when OBJECT_STORE_DRIVER=gcs. Kept with exactly one trailing
   * slash. Empty means unset.
   */
  CONTENT_PUBLIC_BASE_URL: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value === '' ? undefined : value))
    .refine((value) => value === undefined || (isHttpUrl(value) && !/[?#]/.test(value)), CONTENT_URL_RULE)
    .refine(
      (value) => value === undefined || !isHttpUrl(value) || !hasCredentials(value),
      'must not contain a user name or password: it would leak into every public content link',
    )
    // Stored normalised (QA T004): lower-case host, default port dropped, dot segments resolved; one trailing slash.
    .transform((value) => (value === undefined ? undefined : `${new URL(value).href.replace(/\/+$/, '')}/`)),
  /**
   * The CDN purge (Git Issue #49): Publish and rollback purge their files at Cloudflare only when the zone id, the token
   * and CONTENT_PUBLIC_BASE_URL are all set. The token is a secret. Empty means unset.
   */
  CLOUDFLARE_ZONE_ID: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value === '' ? undefined : value))
    // It becomes part of the path of a request that carries the token. The message never repeats the value.
    .refine((value) => value === undefined || /^[A-Za-z0-9]+$/.test(value), 'must be letters and digits only (the Zone ID)'),
  CLOUDFLARE_CACHE_PURGE_TOKEN: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value === '' ? undefined : value)),
  /** Where CMS data comes from; see src/shared/data/repositories.ts. */
  DATA_SOURCE: z.enum(DATA_SOURCES).default('mock'),
  /** Comma-separated browser origins allowed to call the API with credentials. */
  CORS_ORIGINS: csv,
  /**
   * Where the API is reachable from outside (e.g. https://cms-api.example.org): the base of the public content URLs
   * (spec 010). Empty means unset: the request's origin is used. Trailing slashes are removed. No query, fragment, user
   * name or password (Git Issue #105, third review of #108).
   */
  PUBLIC_API_BASE: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value === undefined || value === '' ? undefined : value.replace(/\/+$/, '')))
    .refine((value) => value === undefined || isHttpUrl(value), 'must be an absolute http(s) URL, e.g. https://cms-api.example.org')
    // As CONTENT_PUBLIC_BASE_URL (Git Issue #105, third review of #108): every public URL starts with it.
    .refine((value) => value === undefined || !isHttpUrl(value) || !/[?#]/.test(value), 'must have no query or fragment')
    .refine(
      (value) => value === undefined || !isHttpUrl(value) || !hasCredentials(value),
      'must not contain a user name or password: it would leak into every public URL',
    ),
  /** Express `trust proxy` hop count (1 behind a single load balancer such as Cloud Run). */
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  /** `mock` (development) or `firebase` (Google sign-in through Firebase Authentication, spec 012). */
  AUTH_PROVIDER: z.enum(CONFIG_AUTH_PROVIDERS).default('mock'),
  /** Mock sign-in needs no proof of identity, so production must opt in explicitly. Ignored by `firebase`. */
  ALLOW_MOCK_AUTH: booleanFlag,
  /**
   * Whether an admin may give anyone a reviewer role (Git Issue #61) and whether review assignments exist (Git Issue
   * #62). Off by default: an image from before these roles treats a stored reviewer as an editor, so turn it on only
   * once the previous release knows them too.
   */
  REVIEWERS_ENABLED: booleanFlag,
  /**
   * Which deployment this is (`test`, `production`, …); empty means unset. A safe token (spec 016 T015:
   * `^[a-z][a-z0-9-]{0,31}$`, never `none`), since it marks the database and `db status` prints it. `test` adds the
   * test admins to the allowlist at start-up (MIGRATION.md M23).
   */
  CMS_DEPLOYMENT: z
    .string()
    .optional()
    // Never trimmed: " test" must not quietly become "test" (the deploy check compares the exact value).
    .superRefine((value, ctx) => {
      const problem = value === undefined || value === '' ? undefined : deploymentNameProblem(value);
      if (problem !== undefined) ctx.addIssue({ code: 'custom', message: problem });
    })
    .transform((value) => (value === '' ? undefined : value)),
  /** debug | info | warn | error | silent. */
  LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
  /** Per-IP rate limiting (fixed one-minute windows). */
  RATE_LIMIT_ENABLED: enabledFlag,
  /** General /api requests per IP per minute (previews exempt). */
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
  /** Sign-in, token-creation and token-paste (OAuth authorize) requests per IP per minute. */
  RATE_LIMIT_AUTH_MAX: z.coerce.number().int().positive().default(10),
  /** OAuth registration, token and revocation calls per IP per minute (spec 025: Claude's servers share addresses). */
  RATE_LIMIT_OAUTH_MAX: z.coerce.number().int().positive().default(60),
  /**
   * Whether `/api/mcp` serves (spec 021 D15). Unset means true outside production; in production it must be set
   * (checked below). When false the mount stays and answers 404.
   */
  MCP_ENABLED: z.enum(['true', 'false', '1', '0']).optional(),
  /** MCP POST requests per owner per minute (fixed window, per instance). */
  MCP_RATE_MAX: z.coerce.number().int().positive().default(120),
  /** MCP `tools/call` requests of a non-read tool per owner per minute. */
  MCP_WRITE_RATE_MAX: z.coerce.number().int().positive().default(30),
  /**
   * The largest value (compact JSON, UTF-8 bytes) the gameplay data tools `app_contents_get` and
   * `app_contents_prepare_version` return whole; above it, an outline of its parts (CLT-158, PIN P2).
   */
  MCP_MAX_RESULT_BYTES: z.coerce.number().int().positive().default(262144),
  /**
   * How many `library_upsert_assets` applies run at once in this process (spec 021, research R19). Each holds two
   * database connections (its transaction and the reads of its replan), so 2 x this must stay below PG_POOL_MAX
   * (checked at start-up in Postgres mode); a pool below 2 x this + 2 starts with a warning (`warnIfPoolIsTight`).
   */
  MCP_UPSERT_CONCURRENCY: z.coerce.number().int().positive().default(1),
  /**
   * The most files one uploaded pack may have (spec 028, decision C). Deliberately low (about 3x the largest measured
   * POC pack); raise it on the VM when a real pack is refused.
   */
  PACK_MAX_FILES: z.coerce.number().int().positive().default(2000),
  /** The most bytes one uploaded pack may unpack to (default 300 MiB, about 5x the largest measured POC pack). */
  PACK_MAX_BYTES: z.coerce.number().int().positive().default(314_572_800),
  /**
   * How long `db:migrate` waits for a lock another query holds before it gives up and rolls back (Git Issue #200).
   * Read by the db script only; the server never migrates.
   */
  MIGRATE_LOCK_TIMEOUT_MS: z.coerce.number().int().positive().default(DEFAULT_MIGRATE_LOCK_TIMEOUT_MS),
  /** How long in-flight requests may take to finish after SIGTERM before the process exits 1. */
  SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
});

const REQUIRED_FOR_POSTGRES = 'required when DATA_SOURCE=postgres, and by the db:* scripts';

/** Pool settings, for either way of connecting. */
const poolShape = z.object({
  /** Most connections the pool opens (per instance). */
  PG_POOL_MAX: z.coerce.number().int().positive().default(8),
  /** How long an idle connection is kept, in ms. */
  PG_POOL_IDLE_MS: z.coerce.number().int().min(0).default(30_000),
  /** How long opening a connection may take, in ms. */
  PG_POOL_CONNECT_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
});

/** Read only when DATA_SOURCE=postgres (spec 008) without CLOUD_SQL_CONNECTION_NAME; ignored in mock mode. */
const databaseShape = poolShape.extend({
  /** postgres://user:password@host:port/database. A secret outside local development. */
  DATABASE_URL: z
    .string({ error: REQUIRED_FOR_POSTGRES })
    .trim()
    .min(1, { error: REQUIRED_FOR_POSTGRES, abort: true })
    .regex(/^postgres(ql)?:\/\//, 'must be a postgres:// or postgresql:// URL'),
  /**
   * A file holding only the database password (a compose secret such as /run/secrets/postgres_password; spec 015), so
   * the password is in neither DATABASE_URL nor the environment. Empty means unset.
   */
  DATABASE_PASSWORD_FILE: z.string().trim().optional(),
});

const REQUIRED_FOR_CLOUD_SQL = 'required when CLOUD_SQL_CONNECTION_NAME is set';
const requiredForCloudSql = () =>
  z
    .string({ error: REQUIRED_FOR_CLOUD_SQL })
    .trim()
    .min(1, { error: REQUIRED_FOR_CLOUD_SQL, abort: true });

/**
 * Read when DATA_SOURCE=postgres and CLOUD_SQL_CONNECTION_NAME is set (spec 013): Cloud SQL through Google's connector,
 * with IAM database authentication as the runtime service account. No password and no DATABASE_URL.
 */
const cloudSqlShape = poolShape.extend({
  /** The instance: project:region:instance. */
  CLOUD_SQL_CONNECTION_NAME: z
    .string()
    .trim()
    .regex(
      /^[a-z0-9][a-z0-9.:-]*:[a-z0-9-]+:[a-z0-9-]+$/,
      'must be project:region:instance, e.g. cl-cms-test:us-central1:cl-cms-test-pg',
    ),
  /** The Cloud SQL IAM user: the service account email without ".gserviceaccount.com". */
  DB_IAM_USER: requiredForCloudSql().refine(
    (value) => !value.endsWith('.gserviceaccount.com'),
    'drop ".gserviceaccount.com": Cloud SQL names a service account user like cl-cms-api-runtime@cl-cms-test.iam',
  ),
  /** The database on the instance. */
  DB_NAME: requiredForCloudSql().regex(/^[A-Za-z0-9_-]+$/, 'must be a database name (letters, digits, _ and -)'),
  /** Which address of the instance the connector uses. */
  CLOUD_SQL_IP_TYPE: z.enum(CLOUD_SQL_IP_TYPES).default('PUBLIC'),
  /** One way to connect: a DATABASE_URL next to the connector settings is a mistake. */
  DATABASE_URL: z
    .string()
    .trim()
    .optional()
    .refine(
      (value) => value === undefined || value === '',
      'must be empty when CLOUD_SQL_CONNECTION_NAME is set (one way to connect: the connector or the URL)',
    ),
  /** The connector authenticates with IAM: there is no password. */
  DATABASE_PASSWORD_FILE: z
    .string()
    .trim()
    .optional()
    .refine((value) => value === undefined || value === '', 'must be empty with Cloud SQL (the connector uses IAM, no password)'),
});

const databaseIssue = (variable: 'DATABASE_URL' | 'DATABASE_PASSWORD_FILE', message: string): z.ZodError =>
  new z.ZodError([{ code: 'custom', path: [variable], message, input: undefined }]);
const passwordFileIssue = (message: string): z.ZodError => databaseIssue('DATABASE_PASSWORD_FILE', message);

/**
 * DATABASE_URL with the password from DATABASE_PASSWORD_FILE, when that is set (one trailing newline dropped). The
 * messages never quote the file's content.
 */
const withPasswordFile = (url: string, file: string | undefined): { url: string } | { error: z.ZodError } => {
  if (file === undefined || file === '') return { url };
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    // The URL is not quoted: it may be a secret elsewhere.
    return { error: databaseIssue('DATABASE_URL', 'is not a valid URL, so DATABASE_PASSWORD_FILE cannot add its password') };
  }
  if (parsed.password !== '') {
    return { error: passwordFileIssue('must be unset when DATABASE_URL has a password (keep the password in one place)') };
  }
  let password: string;
  try {
    password = readFileSync(file, 'utf8').replace(/\r?\n$/, '');
  } catch {
    return { error: passwordFileIssue(`cannot be read (${file})`) };
  }
  if (password === '') return { error: passwordFileIssue(`is empty (${file})`) };
  parsed.password = encodeURIComponent(password);
  return { url: parsed.toString() };
};

type DatabaseParse = { success: true; data: DatabaseConfig; error?: undefined } | { success: false; error: z.ZodError };

/** The database settings: the connector when CLOUD_SQL_CONNECTION_NAME is set, else DATABASE_URL. */
const parseDatabase = (source: NodeJS.ProcessEnv): DatabaseParse => {
  const pool = (parsed: z.infer<typeof poolShape>) => ({
    poolMax: parsed.PG_POOL_MAX,
    idleMs: parsed.PG_POOL_IDLE_MS,
    connectTimeoutMs: parsed.PG_POOL_CONNECT_TIMEOUT_MS,
  });
  if ((source['CLOUD_SQL_CONNECTION_NAME'] ?? '').trim() !== '') {
    const parsed = cloudSqlShape.safeParse(source);
    if (!parsed.success) return { success: false, error: parsed.error };
    const { CLOUD_SQL_CONNECTION_NAME, DB_IAM_USER, DB_NAME, CLOUD_SQL_IP_TYPE } = parsed.data;
    return {
      success: true,
      data: {
        cloudSql: { instanceConnectionName: CLOUD_SQL_CONNECTION_NAME, user: DB_IAM_USER, database: DB_NAME, ipType: CLOUD_SQL_IP_TYPE },
        ...pool(parsed.data),
      },
    };
  }
  const parsed = databaseShape.safeParse(source);
  if (!parsed.success) return { success: false, error: parsed.error };
  const target = withPasswordFile(parsed.data.DATABASE_URL, parsed.data.DATABASE_PASSWORD_FILE);
  if ('error' in target) return { success: false, error: target.error };
  const file = parsed.data.DATABASE_PASSWORD_FILE;
  return {
    success: true,
    data: { url: target.url, ...(file === undefined || file === '' ? {} : { passwordFile: file }), ...pool(parsed.data) },
  };
};
const REQUIRED_FOR_FIREBASE = 'required when AUTH_PROVIDER=firebase';
const requiredForFirebase = () =>
  z
    .string({ error: REQUIRED_FOR_FIREBASE })
    .trim()
    .min(1, { error: REQUIRED_FOR_FIREBASE, abort: true });

/** Read only when AUTH_PROVIDER=firebase (spec 012). Public web values, not secrets. */
const firebaseShape = z.object({
  /** The Firebase / Identity Platform project that signs ID tokens (their `aud`). */
  FIREBASE_PROJECT_ID: requiredForFirebase().regex(
    /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/,
    'must be a Firebase project id (6-30 lower-case letters, digits or hyphens), e.g. cl-cms-test',
  ),
  /** The project's web API key (public: the SPA embeds it). */
  FIREBASE_WEB_API_KEY: requiredForFirebase().regex(/^[A-Za-z0-9_-]+$/, 'must be the web API key (letters, digits, - and _)'),
  /** Where the Firebase sign-in helper is served, e.g. <project>.firebaseapp.com or a custom domain. */
  FIREBASE_AUTH_DOMAIN: requiredForFirebase().regex(
    /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i,
    'must be a host name such as cl-cms-test.firebaseapp.com (no https://, no path)',
  ),
  /** Identity Platform tenant of the CMS in a shared (common) auth project. Empty = a dedicated project. */
  FIREBASE_TENANT_ID: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value === undefined || value === '' ? null : value))
    .refine((value) => value === null || /^[A-Za-z0-9-]{1,128}$/.test(value), 'must be a tenant id such as cms-a1b2c'),
});

const toFirebaseConfig = (parsed: z.infer<typeof firebaseShape>): FirebaseWebConfig => ({
  apiKey: parsed.FIREBASE_WEB_API_KEY,
  authDomain: parsed.FIREBASE_AUTH_DOMAIN,
  projectId: parsed.FIREBASE_PROJECT_ID,
  tenantId: parsed.FIREBASE_TENANT_ID,
});


/** Every variable the server reads: the schemas' keys plus ENV_FILE (read before the schema, in server.ts). */
export const ENV_KEYS: readonly string[] = [
  ...Object.keys(envShape.shape),
  ...new Set([...Object.keys(databaseShape.shape), ...Object.keys(cloudSqlShape.shape)]),
  ...Object.keys(firebaseShape.shape),
  'ENV_FILE',
];

const GCS_BUCKET_REQUIRED = 'GCS_CMS_BUCKET is required when OBJECT_STORE_DRIVER=gcs';
/** A fresh object per use: Zod takes ownership of refine parameters. */
const gcsNeedsBucket = () => ({ path: ['GCS_CMS_BUCKET'], message: GCS_BUCKET_REQUIRED });
const needsBucket = (env: { OBJECT_STORE_DRIVER: string; GCS_CMS_BUCKET?: string | undefined }): boolean =>
  env.OBJECT_STORE_DRIVER !== 'gcs' || env.GCS_CMS_BUCKET !== undefined;

const CONTENT_BUCKET_REQUIRED = 'GCS_CONTENT_BUCKET is required when OBJECT_STORE_DRIVER=gcs';

interface ContentSettings {
  OBJECT_STORE_DRIVER: string;
  GCS_CMS_BUCKET?: string | undefined;
  GCS_CONTENT_BUCKET?: string | undefined;
  CONTENT_PUBLIC_BASE_URL?: string | undefined;
}

/**
 * The gcs driver's content rules (spec 027 FR-009, FR-010): both settings present, the content bucket is not the
 * uploads bucket, and the public base is https and, on storage.googleapis.com, exactly /<GCS_CONTENT_BUCKET>/. Other
 * hosts (a CDN) and <bucket>.storage.googleapis.com are not path-checked.
 */
const checkContentSettings = (env: ContentSettings, ctx: z.RefinementCtx): void => {
  if (env.OBJECT_STORE_DRIVER !== 'gcs') return;
  const bucket = env.GCS_CONTENT_BUCKET;
  const issue = (path: string, message: string): void => {
    ctx.addIssue({ code: 'custom', path: [path], message });
  };
  if (bucket === undefined) issue('GCS_CONTENT_BUCKET', CONTENT_BUCKET_REQUIRED);
  else if (bucket === env.GCS_CMS_BUCKET) {
    issue('GCS_CONTENT_BUCKET', 'must not be the uploads bucket (GCS_CMS_BUCKET): raw uploads stay private');
  }
  const base = env.CONTENT_PUBLIC_BASE_URL;
  if (base === undefined) {
    issue('CONTENT_PUBLIC_BASE_URL', 'CONTENT_PUBLIC_BASE_URL is required when OBJECT_STORE_DRIVER=gcs');
    return;
  }
  // Already reported by the setting's own rule.
  if (!isHttpUrl(base)) return;
  const { protocol, hostname: rawHost, pathname } = new URL(base);
  // `storage.googleapis.com.` is the same host as `storage.googleapis.com` (QA, T003).
  const hostname = rawHost.replace(/\.+$/, '');
  if (protocol !== 'https:') issue('CONTENT_PUBLIC_BASE_URL', 'must be https when OBJECT_STORE_DRIVER=gcs');
  else if (hostname === 'storage.cloud.google.com') {
    issue(
      'CONTENT_PUBLIC_BASE_URL',
      'storage.cloud.google.com needs a Google sign-in; use https://storage.googleapis.com/<bucket>/',
    );
  } else if (hostname === 'storage.googleapis.com' && bucket !== undefined && pathname !== `/${bucket}/`) {
    issue('CONTENT_PUBLIC_BASE_URL', `must be https://storage.googleapis.com/${bucket}/, the bucket in GCS_CONTENT_BUCKET`);
  }
};

const envSchema = envShape
  .refine(needsBucket, gcsNeedsBucket())
  .superRefine(checkContentSettings)
  // Only mock sign-in needs the opt-in: Firebase proves identity on its own.
  .refine((env) => env.NODE_ENV !== 'production' || env.AUTH_PROVIDER !== 'mock' || env.ALLOW_MOCK_AUTH, {
    path: ['AUTH_PROVIDER'],
    message: 'Mock auth is disabled in production; set ALLOW_MOCK_AUTH=true to override',
  })
  .refine((env) => env.NODE_ENV !== 'production' || env.MCP_ENABLED !== undefined, {
    path: ['MCP_ENABLED'],
    message: 'required in production: set MCP_ENABLED=true to serve /api/mcp or false to turn it off (it answers 404)',
  })
  .transform((env) => ({ ...env, MCP_ENABLED: env.MCP_ENABLED === undefined ? true : env.MCP_ENABLED === 'true' || env.MCP_ENABLED === '1' }));

export type Env = z.infer<typeof envSchema> & {
  /** The Postgres connection settings; null unless DATA_SOURCE=postgres. */
  database: DatabaseConfig | null;
  /** The Firebase web settings; null unless AUTH_PROVIDER=firebase. */
  firebase: FirebaseWebConfig | null;
};

const invalid = (errors: z.ZodError[]): Error =>
  new Error(`Invalid environment configuration:\n${errors.map((error) => z.prettifyError(error)).join('\n')}`);

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);
  const database = source['DATA_SOURCE'] === 'postgres' ? parseDatabase(source) : undefined;
  const firebase = source['AUTH_PROVIDER'] === 'firebase' ? firebaseShape.safeParse(source) : undefined;
  const errors = [result.error, database?.error, firebase?.error].filter((error) => error !== undefined);
  if (!result.success || (database && !database.success) || (firebase && !firebase.success)) throw invalid(errors);
  if (database?.success && database.data.poolMax <= 2 * result.data.MCP_UPSERT_CONCURRENCY) {
    throw new Error(
      `Invalid environment configuration:\nMCP_UPSERT_CONCURRENCY=${String(result.data.MCP_UPSERT_CONCURRENCY)} needs 2 x ${String(result.data.MCP_UPSERT_CONCURRENCY)} = ${String(2 * result.data.MCP_UPSERT_CONCURRENCY)} database connections at once, but PG_POOL_MAX is ${String(database.data.poolMax)}: raise PG_POOL_MAX above 2 x MCP_UPSERT_CONCURRENCY or lower MCP_UPSERT_CONCURRENCY`,
    );
  }
  return {
    ...result.data,
    database: database?.success ? database.data : null,
    firebase: firebase ? toFirebaseConfig(firebase.data) : null,
  };
}

export interface ServerEnvOptions {
  /** Where invalid configuration is reported: one `start-up failed` line. */
  logger: Pick<Logger, 'error'>;
  /** Stops the process (`process.exit` in the server entry). */
  exit: (code: number) => never;
}

/**
 * For the server entry: like `loadEnv`, but invalid configuration (any variable) is logged as one line with the
 * message, no stack trace, and the process exits 1, the same way a database start-up failure does.
 */
export function loadEnvOrExit(source: NodeJS.ProcessEnv, { logger, exit }: ServerEnvOptions): Env {
  try {
    return loadEnv(source);
  } catch (error: unknown) {
    logger.error('start-up failed', { err: error instanceof Error ? error.message : String(error) });
    return exit(1);
  }
}

/**
 * For the server entry, once its real logger exists (the settings are loaded with an error-only one): one warning when
 * the pool fits the library imports with nothing to spare (CLT-163). `loadEnv` refuses `PG_POOL_MAX <=
 * 2 x MCP_UPSERT_CONCURRENCY`; below `2 x MCP_UPSERT_CONCURRENCY + 2`, the imports running at once can leave everything
 * else (every REST request) one connection. Postgres mode only, like that check.
 */
export function warnIfPoolIsTight(env: Pick<Env, 'database' | 'MCP_UPSERT_CONCURRENCY'>, logger: Pick<Logger, 'warn'>): void {
  const recommendedPoolMax = 2 * env.MCP_UPSERT_CONCURRENCY + 2;
  if (env.database === null || env.database.poolMax >= recommendedPoolMax) return;
  logger.warn('PG_POOL_MAX leaves one connection for everything else while library imports run', {
    PG_POOL_MAX: env.database.poolMax,
    MCP_UPSERT_CONCURRENCY: env.MCP_UPSERT_CONCURRENCY,
    recommendedPoolMax,
  });
}

/**
 * The database settings alone, whatever DATA_SOURCE says: the db scripts (migrate, seed, reset) always need them.
 * A DATABASE_URL, or the Cloud SQL connector settings (spec 013).
 */
export function loadDatabaseConfig(source: NodeJS.ProcessEnv = process.env): DatabaseConfig {
  const database = parseDatabase(source);
  if (!database.success) throw invalid([database.error]);
  return database.data;
}

const objectStoreShape = envShape.pick({ OBJECT_STORE_DIR: true, OBJECT_STORE_DRIVER: true, GCS_CMS_BUCKET: true }).refine(
  needsBucket,
  gcsNeedsBucket(),
);

/** The object store settings of a loaded configuration. */
export function objectStoreConfigOf(
  env: Pick<z.infer<typeof objectStoreShape>, 'OBJECT_STORE_DIR' | 'OBJECT_STORE_DRIVER' | 'GCS_CMS_BUCKET'>,
): ObjectStoreConfig {
  if (env.OBJECT_STORE_DRIVER === 'gcs') {
    if (env.GCS_CMS_BUCKET === undefined) throw new Error(GCS_BUCKET_REQUIRED);
    return { driver: 'gcs', bucket: env.GCS_CMS_BUCKET };
  }
  return { driver: 'local', dir: env.OBJECT_STORE_DIR };
}

/** The object store settings alone, for the db scripts (seed:ftm writes files where the server reads them). */
export function loadObjectStoreConfig(source: NodeJS.ProcessEnv = process.env): ObjectStoreConfig {
  const parsed = objectStoreShape.safeParse(source);
  if (!parsed.success) throw invalid([parsed.error]);
  return objectStoreConfigOf(parsed.data);
}

// The API's own content rules (checkContentSettings): never the uploads bucket, the public base set (code review, T009).
const contentStoreShape = envShape
  .pick({ OBJECT_STORE_DRIVER: true, GCS_CMS_BUCKET: true, GCS_CONTENT_BUCKET: true, CONTENT_PUBLIC_BASE_URL: true })
  .superRefine(checkContentSettings);

/**
 * The content store settings alone, for the db scripts (backfill-packs writes packs where the API writes them; spec
 * 034), checked as the API checks them at start-up.
 */
export function loadContentStoreConfig(source: NodeJS.ProcessEnv = process.env): ObjectStoreConfig {
  const parsed = contentStoreShape.safeParse(source);
  if (!parsed.success) throw invalid([parsed.error]);
  return contentConfigOf(parsed.data).storeConfig;
}

const migrateShape = envShape.pick({ MIGRATE_LOCK_TIMEOUT_MS: true });

/** MIGRATE_LOCK_TIMEOUT_MS alone, for `db:migrate` (Git Issue #200); an empty value means the default. */
export function loadMigrateLockTimeout(source: NodeJS.ProcessEnv = process.env): number {
  const parsed = migrateShape.safeParse({ MIGRATE_LOCK_TIMEOUT_MS: source['MIGRATE_LOCK_TIMEOUT_MS'] || undefined });
  if (!parsed.success) throw invalid([parsed.error]);
  return parsed.data.MIGRATE_LOCK_TIMEOUT_MS;
}

const publicApiBaseShape = envShape.pick({ PUBLIC_API_BASE: true });

/**
 * PUBLIC_API_BASE alone, for the db scripts (the content copy's API base, Git Issue #105): checked as the API checks it,
 * trailing slashes removed; undefined when unset or empty.
 */
export function loadPublicApiBase(source: NodeJS.ProcessEnv = process.env): string | undefined {
  const parsed = publicApiBaseShape.safeParse(source);
  if (!parsed.success) throw invalid([parsed.error]);
  return parsed.data.PUBLIC_API_BASE;
}

const packLimitsShape = envShape.pick({ PACK_MAX_FILES: true, PACK_MAX_BYTES: true });

/** PACK_MAX_FILES and PACK_MAX_BYTES alone, for the db scripts (spec 034), with the API's defaults. */
export function loadPackLimits(source: NodeJS.ProcessEnv = process.env): { maxFiles: number; maxBytes: number } {
  const parsed = packLimitsShape.safeParse(source);
  if (!parsed.success) throw invalid([parsed.error]);
  return { maxFiles: parsed.data.PACK_MAX_FILES, maxBytes: parsed.data.PACK_MAX_BYTES };
}

/** The content store (spec 027): where content is written, and the public base its links start with. */
export interface ContentConfig {
  storeConfig: ObjectStoreConfig;
  /** Ends with exactly one `/`; links are base + key (keys never start with `/`). Unset with the local driver. */
  publicBaseUrl: string | undefined;
}

/** The content store settings of a loaded configuration: the GCS content bucket, or the fixed local folder. */
export function contentConfigOf(
  env: Pick<z.infer<typeof envShape>, 'OBJECT_STORE_DRIVER' | 'GCS_CONTENT_BUCKET' | 'CONTENT_PUBLIC_BASE_URL'>,
): ContentConfig {
  const publicBaseUrl = env.CONTENT_PUBLIC_BASE_URL;
  if (env.OBJECT_STORE_DRIVER === 'gcs') {
    if (env.GCS_CONTENT_BUCKET === undefined) throw new Error(CONTENT_BUCKET_REQUIRED);
    return { storeConfig: { driver: 'gcs', bucket: env.GCS_CONTENT_BUCKET }, publicBaseUrl };
  }
  return { storeConfig: { driver: 'local', dir: CONTENT_STORE_DIR }, publicBaseUrl };
}
