import type { Logger } from '@/shared/http/logging';

export interface ClosableServer {
  /** Stops accepting connections; calls back once in-flight requests have finished. */
  close: (done: (error?: Error) => void) => void;
  closeIdleConnections?: () => void;
}

export interface ShutdownDeps {
  server: ClosableServer;
  /** Marks the instance as draining (readiness → 503, responses close their connection). */
  drain: () => void;
  timeoutMs: number;
  exit: (code: number) => void;
  setTimer?: (fn: () => void, ms: number) => { clear: () => void };
  logger?: Pick<Logger, 'info' | 'warn' | 'error'>;
  /**
   * Releases what the server held (the database pool and the Cloud SQL connector, spec 013). Runs after the server
   * has closed, within the same timeout; a failure exits 1.
   */
  close?: () => Promise<void>;
}

const realTimer = (fn: () => void, ms: number): { clear: () => void } => {
  const handle = setTimeout(fn, ms);
  handle.unref();
  return {
    clear: () => {
      clearTimeout(handle);
    },
  };
};

/**
 * Returns the signal handler. First signal: drain, stop accepting, let in-flight requests finish (closing
 * idle keep-alive sockets), then exit 0, or exit 1 after `timeoutMs`. A second signal exits
 * 1 at once.
 */
export function createShutdown({
  server,
  drain,
  timeoutMs,
  exit,
  setTimer = realTimer,
  logger,
  close = () => Promise.resolve(),
}: ShutdownDeps) {
  let stopping = false;
  return (signal: string): void => {
    if (stopping) {
      logger?.warn('second signal received, exiting now', { signal });
      exit(1);
      return;
    }
    stopping = true;
    logger?.info('shutting down', { signal, timeoutMs });
    drain();
    const timer = setTimer(() => {
      logger?.error('shutdown timed out with requests still in flight', { timeoutMs });
      exit(1);
    }, timeoutMs);
    server.close((error) => {
      if (error) logger?.error('server closed with an error', { err: error.message });
      // The timer keeps running: a close that hangs is cut by it.
      close().then(
        () => {
          timer.clear();
          exit(error ? 1 : 0);
        },
        (closeError: unknown) => {
          timer.clear();
          logger?.error('closing the database failed', {
            err: closeError instanceof Error ? closeError.message : String(closeError),
          });
          exit(1);
        },
      );
    });
    server.closeIdleConnections?.();
  };
}
