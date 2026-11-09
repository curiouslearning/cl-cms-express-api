import { z } from 'zod';
import { InvalidTransitionError } from './state-machine.error';

export interface StateMeta {
  label: string;
  /** Whether a picker offers the state (default true). */
  pickable?: boolean;
}

export interface TransitionMeta {
  label: string;
  /** Text a UI shows before it makes the move. */
  confirm?: string;
}

/** What `GET /_states` serves. */
export interface StateMachineDescription<S extends string> {
  initial: S;
  states: { value: S; label: string; pickable: boolean }[];
  transitions: { from: S; to: S; label: string; confirm?: string }[];
}

/** A model-agnostic set of states and the moves allowed between them (spec 020). */
export interface StateMachine<S extends string> {
  readonly states: readonly S[];
  readonly initial: S;
  /** Whether `from` may move to `to`. A move to the same state is allowed only if the table declares it. */
  can: (from: S, to: S) => boolean;
  /** The states `from` may move to, in declared order. */
  next: (from: S) => S[];
  /**
   * An unknown state throws a `ZodError` (400); a move the table refuses throws `InvalidTransitionError`
   * (409 `INVALID_TRANSITION`, `Cannot change <subject> from <from> to <to>`).
   */
  assertTransition: (from: S, to: S, subject: string) => void;
  /** A Zod enum of the states. */
  readonly schema: z.ZodType<S>;
  describe: () => StateMachineDescription<S>;
}

export interface StateMachineDefinition<S extends string> {
  states: readonly S[];
  transitions: Record<S, readonly S[]>;
  /** Default: the first state. */
  initial?: S;
  /** Defaults: label = the value, pickable = true. */
  stateMeta?: Partial<Record<S, StateMeta>>;
  /** Keyed `from->to`. Default label: the target state. */
  transitionMeta?: Partial<Record<`${S}->${S}`, TransitionMeta>>;
}

/** Defines a machine; an inconsistent definition is a programming error and throws a plain `Error`. */
export function defineStateMachine<S extends string>({
  states,
  transitions,
  initial,
  stateMeta = {},
  transitionMeta = {},
}: StateMachineDefinition<S>): StateMachine<S> {
  const [first, ...rest] = states;
  if (first === undefined) throw new Error('A state machine needs at least one state');
  if (new Set(states).size !== states.length) throw new Error('A state machine has a duplicate state');
  const declared = new Set<string>(states);
  for (const state of states) {
    const targets = (transitions as Partial<Record<S, readonly S[]>>)[state];
    if (!targets) throw new Error(`State "${state}" has no transitions entry (use an empty list for a final state)`);
    for (const target of targets) {
      if (!declared.has(target)) throw new Error(`Transition "${state}" to "${target}": "${target}" is not a declared state`);
    }
  }
  if (initial !== undefined && !declared.has(initial)) throw new Error(`Initial state "${initial}" is not a declared state`);
  const start = initial ?? first;
  const schema = z.enum([first, ...rest]);
  const next = (from: S): S[] => [...transitions[from]];
  return {
    states: [...states],
    initial: start,
    can: (from, to) => transitions[from].includes(to),
    next,
    assertTransition: (from, to, subject) => {
      const source = schema.parse(from);
      const target = schema.parse(to);
      if (!transitions[source].includes(target)) throw new InvalidTransitionError(subject, source, target, next(source));
    },
    schema,
    describe: () => ({
      initial: start,
      states: states.map((value) => ({
        value,
        label: stateMeta[value]?.label ?? value,
        pickable: stateMeta[value]?.pickable ?? true,
      })),
      transitions: states.flatMap((from) =>
        transitions[from].map((to) => {
          const meta = transitionMeta[`${from}->${to}`];
          return { from, to, label: meta?.label ?? to, ...(meta?.confirm === undefined ? {} : { confirm: meta.confirm }) };
        }),
      ),
    }),
  };
}
