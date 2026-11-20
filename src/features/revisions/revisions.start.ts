import type { RevisionHead, StartResult } from './revisions.repository';

export interface StartWithRetryDeps {
  /** One start attempt (the Postgres transaction). */
  attempt: () => Promise<StartResult>;
  /** A fresh read of the running revision, after an attempt lost a race. */
  findRunning: () => Promise<RevisionHead | undefined>;
  isUniqueViolation: (error: unknown) => boolean;
  /** Attempts in total (default 3). */
  maxAttempts?: number;
}

/**
 * Runs `attempt` until it starts or a running revision is found (spec 032 research R3). A simultaneous start makes the
 * insert hit a unique violation; it is caught here, outside the aborted transaction, and a fresh query decides: a
 * running revision → not started; none (the winner already ended) → try again, at most `maxAttempts` times in all.
 */
export async function startWithRetry({ attempt, findRunning, isUniqueViolation, maxAttempts = 3 }: StartWithRetryDeps): Promise<StartResult> {
  for (let tries = 1; ; tries += 1) {
    try {
      return await attempt();
    } catch (error: unknown) {
      if (!isUniqueViolation(error)) throw error;
      const running = await findRunning();
      if (running) return { started: false, running };
      if (tries >= maxAttempts) throw error;
    }
  }
}
