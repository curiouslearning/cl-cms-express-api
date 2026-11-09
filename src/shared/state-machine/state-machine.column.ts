import { varchar } from 'drizzle-orm/pg-core';
import type { StateMachine } from './state-machine';

/**
 * A not-null `varchar(32)` holding a machine's state. The machine fixes the column's TypeScript type and its default
 * must be one of its states; the database does not check the values (the service does, through `assertTransition`).
 */
export const statusColumn = <S extends string>(name: string, machine: StateMachine<S>, defaultState: S) => {
  if (!machine.states.includes(defaultState)) throw new Error(`Column "${name}": "${defaultState}" is not a state of the machine`);
  return varchar(name, { length: 32 }).$type<S>().notNull().default(defaultState);
};
