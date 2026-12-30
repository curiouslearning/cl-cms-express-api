import { getTableConfig, pgTable } from 'drizzle-orm/pg-core';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { withTestServer } from '@test/support/test-server';
import express from 'express';
import { ZodError } from 'zod';
import { errorHandler } from '@/shared/http/error-handler';
import { ServiceUnavailableError } from '@/shared/http/errors';
import { createLogger, requestLogger } from '@/shared/http/logging';
import { CorruptStateError, defineStateMachine, InvalidTransitionError, statusColumn, stateMachineRouter, type StateMachine } from '../index';

type Order = 'placed' | 'shipped' | 'cancelled';

const steps: StepDefinitions = ({ given, then }) => {
  let machine: StateMachine<Order>;
  let lastError: InvalidTransitionError | undefined;

  given('the order machine', () => {
    machine = defineStateMachine<Order>({
      states: ['placed', 'shipped', 'cancelled'],
      transitions: { placed: ['shipped', 'cancelled'], shipped: ['cancelled'], cancelled: [] },
    });
  });

  given('the order machine with labels', () => {
    machine = defineStateMachine<Order>({
      states: ['placed', 'shipped', 'cancelled'],
      transitions: { placed: ['shipped', 'cancelled'], shipped: ['cancelled'], cancelled: [] },
      initial: 'shipped',
      stateMeta: { placed: { label: 'Placed' }, shipped: { label: 'Shipped' }, cancelled: { label: 'Cancelled', pickable: false } },
      transitionMeta: { 'placed->cancelled': { label: 'Cancel', confirm: 'Really cancel?' } },
    });
  });

  then(/^the move (\w+) to (\w+) is allowed$/, (from: Order, to: Order) => {
    expect(machine.can(from, to)).toBe(true);
  });

  then(/^the move (\w+) to (\w+) is refused$/, (from: Order, to: Order) => {
    expect(machine.can(from, to)).toBe(false);
  });

  then(/^the targets from (\w+) (?:are|is) "(.*)"$/, (from: Order, list: string) => {
    expect(machine.next(from).join(',')).toBe(list);
  });

  then(/^asserting (\w+) to (\w+) for order "(.*)" passes$/, (from: Order, to: Order, id: string) => {
    expect(() => {
      machine.assertTransition(from, to, `order "${id}"`);
    }).not.toThrow();
  });

  then(/^asserting (\w+) to (\w+) for order "(.*)" fails with 409 '(.*)'$/, (from: Order, to: Order, id: string, message: string) => {
    let caught: unknown;
    try {
      machine.assertTransition(from, to, `order "${id}"`);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(InvalidTransitionError);
    expect((caught as InvalidTransitionError).status).toBe(409);
    expect((caught as InvalidTransitionError).message).toBe(message);
    lastError = caught as InvalidTransitionError;
  });

  then(/^the error code is "(.*)" and its details are from "(.*)", to "(.*)", allowed "(.*)"$/, (code: string, from: string, to: string, allowed: string) => {
    expect(lastError?.code).toBe(code);
    expect(lastError?.details).toEqual({ from, to, allowed: allowed.split(',') });
  });

  then(/^asserting (\w+) to (\w+) for order "(.*)" fails as a validation error$/, (from: Order, to: Order, id: string) => {
    expect(() => {
      machine.assertTransition(from, to, `order "${id}"`);
    }).toThrow(ZodError);
  });

  then(/^asserting (\w+) to (\w+) for order "(.*)" fails as corrupt state$/, (from: Order, to: Order, id: string) => {
    let caught: unknown;
    try {
      machine.assertTransition(from, to, `order "${id}"`);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(CorruptStateError);
    expect((caught as CorruptStateError).status).toBe(500);
    expect((caught as CorruptStateError).code).toBe('CORRUPT_STATE');
    expect((caught as CorruptStateError).message).not.toContain(from);
  });

  then(/^an HTTP request that asserts (\w+) to (\w+) answers 500 "(.*)" without "(.*)" and logs the subject and the stored value$/,
    async (from: string, to: string, code: string, secret: string) => {
      const lines: string[] = [];
      const app = express()
        .use(requestLogger(createLogger({ write: (line) => lines.push(line) })))
        .get('/boom', () => {
          machine.assertTransition(from, to, 'order "A1"');
        })
        .use(errorHandler);
      const res = await withTestServer(app, (agent) => agent.get('/boom'));
      expect(res.status).toBe(500);
      expect((res.body as { error: { code: string } }).error.code).toBe(code);
      expect(res.text).not.toContain(secret);
      const logged = lines.map((line) => JSON.parse(line) as Record<string, unknown>).find((line) => line['msg'] === 'request failed');
      expect(logged).toMatchObject({ level: 'error', code: 'CORRUPT_STATE', fields: { subject: 'order "A1"', stored: from } });
      expect(logged).not.toHaveProperty('stored');
    },
  );

  then('an HTTP request that fails with a 503 logs one error line and no failed-request line', async () => {
    const lines: string[] = [];
    const app = express()
      .use(requestLogger(createLogger({ write: (line) => lines.push(line) })))
      .get('/down', () => {
        throw new ServiceUnavailableError('Keys are unavailable');
      })
      .use(errorHandler);
    const res = await withTestServer(app, (agent) => agent.get('/down'));
    expect(res.status).toBe(503);
    const logged = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(logged.filter((line) => line['level'] === 'error').map((line) => line['msg'])).toEqual(['request completed']);
  });

  then(/^the schema options are "(.*)"$/, (list: string) => {
    expect(machine.schema.options.join(',')).toBe(list);
  });

  then(/^the status column with the default "(.*)" is refused$/, (state: string) => {
    expect(() => statusColumn('state', machine, state as Order)).toThrow('is not a state of the machine');
  });

  then(/^the description starts at "(.*)" with states "(.*)"$/, (initial: string, states: string) => {
    const d = machine.describe();
    expect(d.initial).toBe(initial);
    expect(d.states.map((s) => `${s.value}:${s.label}:${String(s.pickable)}`).join(',')).toBe(states);
  });

  then(/^the description has transitions "(.*)"$/, (list: string) => {
    expect(machine.describe().transitions.map((t) => `${t.from}>${t.to}`).join(',')).toBe(list);
  });

  then(/^the transition "(.*)>(.*)" is labelled "(.*)" with confirm "(.*)"$/, (from: string, to: string, label: string, confirm: string) => {
    const t = machine.describe().transitions.find((x) => x.from === from && x.to === to);
    expect(t?.label).toBe(label);
    expect(t?.confirm).toBe(confirm);
  });

  then(/^the transition "(.*)>(.*)" is labelled "(.*)" with no confirm$/, (from: string, to: string, label: string) => {
    const t = machine.describe().transitions.find((x) => x.from === from && x.to === to);
    expect(t?.label).toBe(label);
    expect(t).not.toHaveProperty('confirm');
  });

  then('GET /_states on its router answers 200 with the description', async () => {
    const app = express().use('/orders', stateMachineRouter(machine)).use(errorHandler);
    const res = await withTestServer(app, (agent) => agent.get('/orders/_states'));
    expect(res.status).toBe(200);
    expect(res.body).toEqual(machine.describe());
  });

  then(/^the schema accepts "(.*)"$/, (value: string) => {
    expect(machine.schema.safeParse(value).success).toBe(true);
  });

  then(/^the schema rejects "(.*)"$/, (value: string) => {
    expect(machine.schema.safeParse(value).success).toBe(false);
  });

  then(/^defining a machine with (.*) throws "(.*)"$/, (definition: string, message: string) => {
    const defs: Record<string, () => unknown> = {
      'a state without transitions': () =>
        defineStateMachine<'a' | 'b'>({ states: ['a', 'b'], transitions: { a: ['b'] } as unknown as Record<'a' | 'b', readonly ('a' | 'b')[]> }),
      'a target that is not a state': () =>
        defineStateMachine<'a'>({ states: ['a'], transitions: { a: ['z' as 'a'] } }),
      'duplicate states': () => defineStateMachine<'a'>({ states: ['a', 'a'], transitions: { a: [] } }),
      'an initial state that is not declared': () =>
        defineStateMachine<'a'>({ states: ['a'], transitions: { a: [] }, initial: 'z' as 'a' }),
      'transitions for a non-state': () =>
        defineStateMachine<'a'>({ states: ['a'], transitions: { a: [], x: [] } as unknown as Record<'a', readonly 'a'[]> }),
      'a target listed twice': () => defineStateMachine<'a' | 'b'>({ states: ['a', 'b'], transitions: { a: ['b', 'b'], b: [] } }),
      'metadata for a non-state': () =>
        defineStateMachine<'a'>({ states: ['a'], transitions: { a: [] }, stateMeta: { x: { label: 'X' } } as unknown as { a: { label: string } } }),
      'metadata for a missing move': () =>
        defineStateMachine<'a' | 'b'>({ states: ['a', 'b'], transitions: { a: [], b: [] }, transitionMeta: { 'a->b': { label: 'Go' } } }),
      'metadata for an inherited key': () =>
        defineStateMachine<'a'>({ states: ['a'], transitions: { a: [] }, transitionMeta: { 'constructor->a': { label: 'X' } } as unknown as { 'a->a': { label: string } } }),
      'no states': () => defineStateMachine<never>({ states: [], transitions: {} }),
    };
    const define = defs[definition];
    if (!define) throw new Error(`unknown definition ${definition}`);
    expect(define).toThrow(message);
  });

  then(/^the status column "(.*)" defaults to "(.*)", is not null and holds up to 32 characters$/, (name: string, def: string) => {
    const table = pgTable('orders', { state: statusColumn(name, machine, 'placed') });
    const [column] = getTableConfig(table).columns;
    expect(column?.name).toBe(name);
    expect(column?.default).toBe(def);
    expect(column?.notNull).toBe(true);
    expect((column as unknown as { length: number }).length).toBe(32);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'state-machine.service.feature'))], [steps]);
