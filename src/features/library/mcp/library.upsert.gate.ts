import { ConflictError } from '@/shared/http/errors';

/** How long an apply waits for its turn before it is refused (research R19). */
export const DEFAULT_GATE_WAIT_MS = 15_000;

/**
 * The process-wide gate of `library_upsert_assets` applies (spec 021, research R19). An apply holds two database
 * connections (its transaction and the reads of its replan), so only `size` applies run at once; the rest wait here,
 * OUTSIDE any transaction and holding no connection, in arrival order. An apply that has waited `waitMs` is refused
 * with CONFLICT (retry shortly). Dry runs never use the gate.
 */
export interface ApplyGate {
  /** Runs `work` when a place is free; releases the place when it settles. */
  run: <T>(work: () => Promise<T>) => Promise<T>;
}

export function createApplyGate({ size, waitMs = DEFAULT_GATE_WAIT_MS }: { size: number; waitMs?: number }): ApplyGate {
  let running = 0;
  const waiting: { start: () => void }[] = [];

  const release = (): void => {
    running -= 1;
    const next = waiting.shift();
    if (next) next.start();
  };

  const enter = (): Promise<void> => {
    if (running < size) {
      running += 1;
      return Promise.resolve();
    }
    return new Promise<void>((resolve, reject) => {
      const entry = {
        start: () => {
          clearTimeout(timer);
          running += 1;
          resolve();
        },
      };
      const timer = setTimeout(() => {
        waiting.splice(waiting.indexOf(entry), 1);
        reject(new ConflictError('Another library import is running; try again shortly'));
      }, waitMs);
      // The wait alone never keeps the process alive (CLT-163).
      timer.unref();
      waiting.push(entry);
    });
  };

  return {
    run: async (work) => {
      await enter();
      try {
        return await work();
      } finally {
        release();
      }
    },
  };
}
