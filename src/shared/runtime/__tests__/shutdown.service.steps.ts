import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createShutdown } from '../shutdown';

const steps: StepDefinitions = ({ given, when, then }) => {
  let draining: boolean;
  let closedServer: boolean;
  let dbClosed: boolean;
  let exitCodes: number[];
  let finishInFlight: (() => void) | undefined;
  let timer: { fn: () => void; ms: number; cleared: boolean } | undefined;
  let onSignal: (signal: string) => void;

  given(/^a running server with requests in flight and a shutdown timeout of (\d+) ms$/, (ms: string) => {
    draining = false;
    closedServer = false;
    dbClosed = false;
    exitCodes = [];
    finishInFlight = undefined;
    timer = undefined;
    onSignal = createShutdown({
      server: {
        close: (done) => {
          closedServer = true;
          finishInFlight = () => {
            done();
          };
        },
        closeIdleConnections: () => undefined,
      },
      drain: () => {
        draining = true;
      },
      close: () => {
        dbClosed = true;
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

  when('the in-flight requests finish', () => {
    finishInFlight?.();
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

  then('the database should still be open', () => {
    expect(dbClosed).toBe(false);
    expect(exitCodes).toEqual([]);
  });

  then('the database should be closed', () => {
    expect(dbClosed).toBe(true);
  });

  then(/^the process should exit with (\d+)$/, (code: string) => {
    expect(exitCodes[0]).toBe(Number(code));
  });

  then('the shutdown timer should be cleared', () => {
    expect(timer?.cleared).toBe(true);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'shutdown.service.feature'))], [steps]);
