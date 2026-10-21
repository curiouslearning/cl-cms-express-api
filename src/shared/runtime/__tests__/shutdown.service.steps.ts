import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createShutdown } from '../shutdown';

const steps: StepDefinitions = ({ given, when, then }) => {
  let draining: boolean;
  let closedServer: boolean;
  let exitCodes: number[];
  let finishInFlight: (() => void) | undefined;
  let timer: { fn: () => void; ms: number; cleared: boolean } | undefined;
  let onSignal: (signal: string) => void;
  /** What happened, in order: "server" when it closed, "database" when its close started. */
  let events: string[];
  /** null: the database closes at once; otherwise the close waits for these. */
  let pendingClose: { resolve: () => void; reject: (error: Error) => void } | null;
  let manualClose: boolean;

  /** Lets the shutdown's awaited steps run. */
  const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

  given(/^a running server with requests in flight and a shutdown timeout of (\d+) ms$/, (ms: string) => {
    draining = false;
    closedServer = false;
    exitCodes = [];
    finishInFlight = undefined;
    timer = undefined;
    events = [];
    pendingClose = null;
    manualClose = false;
    onSignal = createShutdown({
      close: () => {
        events.push('database');
        if (!manualClose) return Promise.resolve();
        return new Promise<void>((resolve, reject) => {
          pendingClose = { resolve, reject };
        });
      },
      server: {
        close: (done) => {
          closedServer = true;
          finishInFlight = () => {
            events.push('server');
            done();
          };
        },
        closeIdleConnections: () => undefined,
      },
      drain: () => {
        draining = true;
      },
      timeoutMs: Number(ms),
      exit: (code) => {
        exitCodes.push(code);
      },
      setTimer: (fn, delay) => {
        const handle = { fn, ms: delay, cleared: false };
        timer = handle;
        return {
          clear: () => {
            handle.cleared = true;
          },
        };
      },
    });
  });

  when(/^"(.*)" is received$/, (signal: string) => {
    onSignal(signal);
  });

  given('the database closes only when told', () => {
    manualClose = true;
  });

  when('the in-flight requests finish', async () => {
    finishInFlight?.();
    await settle();
  });

  then('the database should be closing', () => {
    expect(events).toContain('database');
  });

  when('the database finishes closing', async () => {
    pendingClose?.resolve();
    await settle();
  });

  when('the database fails to close', async () => {
    pendingClose?.reject(new Error('pool end failed'));
    await settle();
  });

  then('the server should have closed before the database', () => {
    expect(events).toEqual(['server', 'database']);
  });

  when(/^(\d+) ms pass$/, (ms: string) => {
    if (timer && !timer.cleared && Number(ms) >= timer.ms) timer.fn();
  });

  then('the instance should be draining', () => {
    expect(draining).toBe(true);
  });

  then('the server should stop accepting connections', () => {
    expect(closedServer).toBe(true);
  });

  then('the process should not have exited yet', () => {
    expect(exitCodes).toEqual([]);
  });

  then(/^the process should exit with (\d+)$/, (code: string) => {
    expect(exitCodes[0]).toBe(Number(code));
  });

  then('the shutdown timer should be cleared', () => {
    expect(timer?.cleared).toBe(true);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'shutdown.service.feature'))], [steps]);
