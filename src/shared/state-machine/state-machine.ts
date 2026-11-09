import { z } from 'zod';
import { CorruptStateError, InvalidTransitionError } from './state-machine.error';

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
  /** Whether `from` may move to `to`. False for a `from` that is not a state (one bad row must not break a list). */
  can: (from: string, to: string) => boolean;
  /** The states `from` may move to, in declared order; `[]` for a `from` that is not a state. */
  next: (from: string) => S[];
  /**
   * An unknown `to` (a request value) throws a `ZodError` (400). A `from` that is not a state (a stored value) throws
   * `CorruptStateError` (500, nothing echoed). A move the table refuses throws `InvalidTransitionError` (409
   * `INVALID_TRANSITION`, `Cannot change <subject> from <from> to <to>`).
   */
  assertTransition: (from: string, to: string, subject: string) => void;
  /** A Zod enum of the states. */
  readonly schema: z.ZodEnum<{ [K in S]: K }>;
  describe: () => StateMachineDescription<S>;
}

export interface StateMachineDefinition<S extends string> {
  states: readonly S[];
  transitions: Record<S, readonly S[]>;
  /** Default: the first state. */
  initial?: S;
  /** Defaults: label = the value, pickable = true. */
  stateMeta?: Partial<Record<S, StateMeta>>;
  /** Keyed `from->to`; each key must be a move of the table. Default label: the target state. */
  transitionMeta?: Partial<Record<`${S}->${S}`, TransitionMeta>>;
}

/** Defines a machine; an inconsistent definition is a programming error and throws a plain `Error` at once. */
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
  const table = transitions as Record<string, readonly string[] | undefined>;
  const targetsOf = (from: string): readonly string[] => (Object.hasOwn(table, from) ? (table[from] ?? []) : []);
  for (const key of Object.keys(table)) {
    if (!declared.has(key)) throw new Error(`Transitions are given for "${key}", which is not a declared state`);
  }
  for (const state of states) {
    const targets = table[state];
    if (!targets) throw new Error(`State "${state}" has no transitions entry (use an empty list for a final state)`);
    if (new Set(targets).size !== targets.length) throw new Error(`State "${state}" lists a target twice`);
    for (const target of targets) {
      if (!declared.has(target)) throw new Error(`Transition "${state}" to "${target}": "${target}" is not a declared state`);
    }
  }
  if (initial !== undefined && !declared.has(initial)) throw new Error(`Initial state "${initial}" is not a declared state`);
  for (const key of Object.keys(stateMeta)) {
    if (!declared.has(key)) throw new Error(`Metadata is given for "${key}", which is not a declared state`);
  }
  for (const key of Object.keys(transitionMeta)) {
    const [from = '', to = ''] = key.split('->');
    if (!targetsOf(from).includes(to)) throw new Error(`Metadata is given for the move "${key}", which is not in the transition table`);
  }
  const start = initial ?? first;
  const schema = z.enum([first, ...rest]) as unknown as z.ZodEnum<{ [K in S]: K }>;
  const next = (from: string): S[] => [...targetsOf(from)] as S[];
  return {
    states: [...states],
    initial: start,
    can: (from, to) => targetsOf(from).includes(to),
    next,
    assertTransition: (from, to, subject) => {
      const target = schema.parse(to);
      if (!Object.hasOwn(table, from)) throw new CorruptStateError(subject, from);
      if (!targetsOf(from).includes(target)) throw new InvalidTransitionError(subject, from, target, targetsOf(from));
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
        targetsOf(from).map((to) => {
          const meta = (transitionMeta as Record<string, TransitionMeta | undefined>)[`${from}->${to}`];
          return { from, to: to as S, label: meta?.label ?? to, ...(meta?.confirm === undefined ? {} : { confirm: meta.confirm }) };
        }),
      ),
    }),
  };
}
