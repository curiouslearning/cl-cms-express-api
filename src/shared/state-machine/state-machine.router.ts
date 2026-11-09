import { Router } from 'express';
import type { StateMachine } from './state-machine';

/**
 * `GET /_states`: the machine's labels, pickable flags and transitions (its `describe()`). A model mounts it with
 * `router.use(stateMachineRouter(machine))` before its `/:id` routes; `_states` cannot be an id that starts with a letter or digit.
 */
export function stateMachineRouter<S extends string>(machine: StateMachine<S>): Router {
  const router = Router();
  router.get('/_states', (_req, res) => {
    res.json(machine.describe());
  });
  return router;
}
