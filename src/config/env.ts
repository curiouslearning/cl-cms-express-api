import { z } from 'zod';
import { DATA_SOURCES } from '@/shared/data/repositories';
import { LOG_LEVELS } from '@/shared/http/logging';

const csv = z
  .string()
  .default('')
  .transform((value) =>
    value
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item.length > 0),
  );

const booleanFlag = z
  .enum(['true', 'false', '1', '0'])
  .default('false')
  .transform((value) => value === 'true' || value === '1');

const enabledFlag = z
  .enum(['true', 'false', '1', '0'])
  .default('true')
  .transform((value) => value === 'true' || value === '1');

/** The AUTH_PROVIDER values the configuration accepts (scripts/ci/check-deploy-env.sh must know each one). */
export const CONFIG_AUTH_PROVIDERS = ['mock'] as const;

const envShape = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  /** Directory of the local mock object store (ZIPs, icons). */
  OBJECT_STORE_DIR: z.string().min(1).default('data/objects'),
  /** Where CMS data comes from; see src/shared/data/repositories.ts. */
  DATA_SOURCE: z.enum(DATA_SOURCES).default('mock'),
  /** Comma-separated browser origins allowed to call the API with credentials. */
  CORS_ORIGINS: csv,
  /** Express `trust proxy` hop count (1 behind a single load balancer such as Cloud Run). */
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  AUTH_PROVIDER: z.enum(CONFIG_AUTH_PROVIDERS).default('mock'),
  /** Mock auth trusts a request header, so production must opt in explicitly. */
  ALLOW_MOCK_AUTH: booleanFlag,
  /** debug | info | warn | error | silent. */
  LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
  /** Per-IP rate limiting (fixed one-minute windows). */
  RATE_LIMIT_ENABLED: enabledFlag,
  /** General /api requests per IP per minute (previews exempt). */
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
  /** Sign-in and token-creation requests per IP per minute. */
  RATE_LIMIT_AUTH_MAX: z.coerce.number().int().positive().default(10),
  /** How long in-flight requests may take to finish after SIGTERM before the process exits 1. */
  SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
});

/** Every variable the server reads: the schema's keys plus ENV_FILE (read before the schema, in server.ts). */
export const ENV_KEYS: readonly string[] = [...Object.keys(envShape.shape), 'ENV_FILE'];

const envSchema = envShape
  // Mock is the only provider today; once a real one exists, apply this only when AUTH_PROVIDER is mock.
  .refine((env) => env.NODE_ENV !== 'production' || env.ALLOW_MOCK_AUTH, {
    path: ['AUTH_PROVIDER'],
    message: 'Mock auth is disabled in production; set ALLOW_MOCK_AUTH=true to override',
  });

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new Error(`Invalid environment configuration:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
