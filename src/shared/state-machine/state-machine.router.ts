import { Router, type RequestHandler } from 'express';
import type { StateMachine } from './state-machine';

/** The handler of `GET /_states`: the machine's labels, pickable flags and transitions (its `describe()`). */
export const stateMachineHandler =
  <S extends string>(machine: StateMachine<S>): RequestHandler =>
  (_req, res) => {
    res.json(machine.describe());
  };

/** The route path every model serves its machine on; `_states` cannot be an id that starts with a letter or digit. */
export const STATES_PATH = '/_states';

/**
 * A router serving `GET /_states`: a model mounts it with `router.use(stateMachineRouter(machine))` before its `/:id`
 * routes. (The contract test inspects only a router's own routes, so a router that documents the path in openapi
 * registers it with `router.get(STATES_PATH, stateMachineHandler(machine))` instead.)
 */
export function stateMachineRouter<S extends string>(machine: StateMachine<S>): Router {
  const router = Router();
  router.get(STATES_PATH, stateMachineHandler(machine));
  return router;
}
