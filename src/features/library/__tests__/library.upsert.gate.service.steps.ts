import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createApplyGate, type ApplyGate } from '../mcp/library.upsert.gate';

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

const steps: StepDefinitions = ({ given, when, then }) => {
  let gate: ApplyGate;
  let started: number[];
  let peak: number;
  let outcomes: PromiseSettledResult<unknown>[];

  given(/^a gate of size (\d+) that waits up to (\d+) ms$/, (size: string, waitMs: string) => {
    gate = createApplyGate({ size: Number(size), waitMs: Number(waitMs) });
    started = [];
    peak = 0;
  });

  when(/^(\d+) works are submitted at once and each takes (\d+) ms$/, async (count: string, ms: string) => {
    let running = 0;
    outcomes = await Promise.allSettled(
      Array.from({ length: Number(count) }, (_v, n) =>
        gate.run(async () => {
          started.push(n + 1);
          running += 1;
          peak = Math.max(peak, running);
          await sleep(Number(ms));
          running -= 1;
        }),
      ),
    );
  });

  when('a work that fails is followed by a work that succeeds', async () => {
    outcomes = await Promise.allSettled([
      gate.run(() => Promise.reject(new Error('the work failed'))),
      gate.run(() => {
        started.push(2);
        return Promise.resolve();
      }),
    ]);
  });

  then(/^they ran in the order ([\d, ]+) and never more than (\d+) at the same time$/, (order: string, most: string) => {
    expect(started.join(', ')).toBe(order);
    expect(peak).toBeLessThanOrEqual(Number(most));
    expect(outcomes.every((o) => o.status === 'fulfilled')).toBe(true);
  });

  then(/^work (\d+) was refused with CONFLICT "(.*)"$/, (n: string, message: string) => {
    const outcome = outcomes[Number(n) - 1];
    expect(outcome?.status).toBe('rejected');
    expect((outcome as PromiseRejectedResult).reason).toMatchObject({ status: 409, code: 'CONFLICT', message });
  });

  then('only work 1 ran', () => {
    expect(started).toEqual([1]);
  });

  then("the first work's error reached its caller and the second work ran", () => {
    expect(outcomes[0]?.status).toBe('rejected');
    expect(outcomes[1]?.status).toBe('fulfilled');
    expect(started).toEqual([2]);
  });

  let waitTimerKeepsAlive: boolean | undefined;
  when('a work holds the gate while a second work waits for its turn', async () => {
    // The gate starts one timer, for the second work's wait; Node's `hasRef()` says whether it keeps the process alive.
    const timers = jest.spyOn(global, 'setTimeout');
    let finish!: () => void;
    const first = gate.run(() => new Promise<void>((resolve) => (finish = resolve)));
    const second = gate.run(() => {
      started.push(2);
      return Promise.resolve();
    });
    const timer = timers.mock.results[0]?.value as NodeJS.Timeout | undefined;
    timers.mockRestore();
    waitTimerKeepsAlive = timer?.hasRef();
    await sleep(10);
    finish();
    await Promise.all([first, second]);
  });

  then("the waiting work's timer does not keep the process alive", () => {
    expect(waitTimerKeepsAlive).toBe(false);
  });

  then('the waiting work ran once the first one finished', () => {
    expect(started).toEqual([2]);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'library.upsert.gate.service.feature'))], [steps]);
