import { z } from 'zod';
import { DATA_SOURCES } from '@/shared/data/repositories';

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

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    DATABASE_URL: z.string().min(1).default('data/app.db'),
    MIGRATIONS_DIR: z.string().min(1).default('drizzle'),
    /** Where CMS data comes from; see src/shared/data/repositories.ts. */
    DATA_SOURCE: z.enum(DATA_SOURCES).default('mock'),
    /** Comma-separated browser origins allowed to call the API with credentials. */
    CORS_ORIGINS: csv,
    /** Express `trust proxy` hop count (1 behind a single load balancer such as Cloud Run). */
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),
    AUTH_PROVIDER: z.enum(['mock']).default('mock'),
    /** Mock auth identity when no X-Mock-User header is sent; empty = anonymous. */
    MOCK_AUTH_DEFAULT_USER: z.string().trim().default('admin@curiouslearning.org'),
    /** Mock auth trusts a request header, so production must opt in explicitly. */
    ALLOW_MOCK_AUTH: booleanFlag,
  })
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
