import type { Logger } from '@/shared/http/logging';

export type CheckStatus = 'ok' | 'failed';

export type Readiness =
  | { status: 'ready'; checks: Record<string, CheckStatus> }
  | { status: 'not-ready'; checks: Record<string, CheckStatus> }
  | { status: 'draining' };

export interface HealthResponse {
  status: 'ok';
  uptime: number;
}

export interface HealthServiceDeps {
  /** Named readiness checks; each resolves when its dependency answers. */
  checks: Record<string, () => Promise<unknown>>;
  /** True once shutdown has started. */
  isDraining: () => boolean;
  /** Per-check timeout (default 2 s). */
  timeoutMs?: number;
  logger?: Pick<Logger, 'warn'>;
  uptime?: () => number;
}

export interface HealthService {
  live: () => HealthResponse;
  ready: () => Promise<Readiness>;
}

const withTimeout = (check: () => Promise<unknown>, ms: number): Promise<unknown> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`timed out after ${String(ms)} ms`));
    }, ms);
    timer.unref();
    check().then(
      (value: unknown) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });

export function createHealthService({
  checks,
  isDraining,
  timeoutMs = 2000,
  logger,
  uptime = () => process.uptime(),
}: HealthServiceDeps): HealthService {
  return {
    live: () => ({ status: 'ok', uptime: uptime() }),

    ready: async () => {
      if (isDraining()) return { status: 'draining' };
      const results = await Promise.all(
        Object.entries(checks).map(async ([name, check]): Promise<[string, CheckStatus]> => {
          try {
            await withTimeout(check, timeoutMs);
            return [name, 'ok'];
          } catch (error: unknown) {
            // Details stay in the logs; probes only see "failed".
            logger?.warn('readiness check failed', { check: name, err: error instanceof Error ? error.message : String(error) });
            return [name, 'failed'];
          }
        }),
      );
      const statuses = Object.fromEntries(results);
      return results.every(([, status]) => status === 'ok')
        ? { status: 'ready', checks: statuses }
        : { status: 'not-ready', checks: statuses };
    },
  };
}
