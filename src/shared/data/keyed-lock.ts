/** Runs `run` after every earlier run for the same key has settled. */
export type KeyedLock = <T>(key: string, run: () => Promise<T>) => Promise<T>;

/**
 * An in-process lock per key, for the mock repositories: what Postgres row locks do for the real ones (for example,
 * a language delete and a create that refers to the language never interleave).
 */
export function createKeyedLock(): KeyedLock {
  const tails = new Map<string, Promise<unknown>>();
  return <T>(key: string, run: () => Promise<T>): Promise<T> => {
    const previous = tails.get(key) ?? Promise.resolve();
    const result = previous.then(run, run);
    const tail = result.catch(() => undefined);
    tails.set(key, tail);
    void tail.then(() => {
      if (tails.get(key) === tail) tails.delete(key);
    });
    return result;
  };
}

/** No lock: runs at once (single-repository use, tests). */
export const noLock: KeyedLock = (_key, run) => run();
