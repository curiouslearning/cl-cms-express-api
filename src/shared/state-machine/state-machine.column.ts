import { varchar } from 'drizzle-orm/pg-core';
import type { StateMachine } from './state-machine';

/**
 * A not-null `varchar(32)` holding a machine's state. The machine fixes the column's TypeScript type; the database
 * does not check the values (the service does, through `assertTransition`).
 */
export const statusColumn = <S extends string>(name: string, _machine: StateMachine<S>, defaultState: S) =>
  varchar(name, { length: 32 }).$type<S>().notNull().default(defaultState);
