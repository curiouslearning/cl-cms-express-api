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
  /** Releases resources (the database) after the server has closed. */
  close: () => void;
  timeoutMs: number;
  exit: (code: number) => void;
  setTimer?: (fn: () => void, ms: number) => { clear: () => void };
  logger?: Pick<Logger, 'info' | 'warn' | 'error'>;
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
 * idle keep-alive sockets), close the database, exit 0, or exit 1 after `timeoutMs`. A second signal exits
 * 1 at once.
 */
export function createShutdown({ server, drain, close, timeoutMs, exit, setTimer = realTimer, logger }: ShutdownDeps) {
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
      timer.clear();
      close();
      if (error) logger?.error('server closed with an error', { err: error.message });
      exit(error ? 1 : 0);
    });
    server.closeIdleConnections?.();
  };
}
