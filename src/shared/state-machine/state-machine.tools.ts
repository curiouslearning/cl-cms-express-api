import type { z } from 'zod';
import { defineTool, withNextStep, type RegisteredTool, type Requires, type TouchedField } from '@/features/mcp';
import { CodedConflictError, ForbiddenError } from '@/shared/http/errors';
import type { StateMachine } from './state-machine';
import { InvalidTransitionError } from './state-machine.error';

/** What `changeStatusTool` needs: the machine, the record's id input and the service call. */
export interface ChangeStatusToolOptions<S extends string, Shape extends z.ZodRawShape, O> {
  /** The tool is `<domain>_change_status`, e.g. `languages`. */
  domain: string;
  /** The record in prose, e.g. `language`: the title and the description use it. */
  noun: string;
  machine: StateMachine<S>;
  /** The id input fields (e.g. `{ code }` or `{ reviewId }`); `status` is added by the builder. */
  id: z.ZodObject<Shape>;
  /** The service call: moves the record to `to`, or throws (an `InvalidTransitionError` for a move the machine refuses). */
  changeStatus: (id: z.output<z.ZodObject<Shape>>, to: S) => Promise<O>;
  output: z.ZodType<O>;
  /** Domain text placed before the generated part (what a move does to the record, for example). */
  description?: string;
  /** Targets an AI client may not move a record to: refused with FORBIDDEN and `reason`, without calling the service. */
  blockedTargets?: { states: readonly S[]; reason: string };
  /**
   * Optional: throws (the domain's NotFoundError) when the id names no record. Called only when the target is blocked,
   * before the FORBIDDEN, so an unknown record answers NOT_FOUND first; an allowed move costs no extra read (the service
   * checks it). Without it a blocked target is FORBIDDEN whether or not the record exists.
   */
  assertExists?: (id: z.output<z.ZodObject<Shape>>) => Promise<void>;
  /** Recorded for the write log before the call, so a refused attempt is still attributed to its record. */
  subject?: { field: TouchedField; of: (id: z.output<z.ZodObject<Shape>>) => string };
  /** Default `edit`. */
  requires?: Exclude<Requires, 'read'>;
  /** Default false: a status move is undone by another move. */
  destructive?: boolean;
}

interface TransitionDetails {
  from: string;
  to: string;
  allowed: string[];
}

/**
 * Builds `<domain>_change_status` from a state machine (spec 022): the `status` enum, the description (states, moves
 * with their labels and confirmation texts, final states, targets refused to AI) and the refusal text all come from the
 * machine, so a model sees exactly the rules the service enforces.
 */
export function changeStatusTool<S extends string, Shape extends z.ZodRawShape, O>(
  options: ChangeStatusToolOptions<S, Shape, O>,
): RegisteredTool {
  const { domain, noun, machine, id, changeStatus, output, description, blockedTargets, subject, assertExists } = options;
  if (Object.hasOwn(id.shape, 'status')) throw new Error(`changeStatusTool(${domain}): the id input cannot have a "status" field`);
  const blocked = new Set<string>(blockedTargets?.states ?? []);
  const machineDescription = machine.describe();
  const labelOf = (from: string, to: string): string =>
    machineDescription.transitions.find((t) => t.from === from && t.to === to)?.label ?? to;

  const statuses = `Statuses: ${machineDescription.states
    .map((s) => `${s.value} (${s.label}${s.pickable ? '' : ', not offered in pickers'})`)
    .join(', ')}.`;
  const moves = machineDescription.transitions
    .filter((t) => !blocked.has(t.to))
    .map((t) => `${t.from} → ${t.to} (${t.label}${t.confirm === undefined ? '' : `: ${t.confirm}`})`);
  const finals = machine.states.filter((s) => machine.next(s).length === 0);
  const generated = [
    statuses,
    `Allowed moves: ${moves.length > 0 ? moves.join('; ') : 'none'}.`,
    ...(finals.length > 0 ? [`Final (no move out): ${finals.join(', ')}.`] : []),
    ...(blockedTargets ? [`Not available to AI clients: moving to ${blockedTargets.states.join(', ')} (${blockedTargets.reason}); such a call is refused with FORBIDDEN.`] : []),
    `A move that is not listed is refused with CONFLICT naming the moves allowed from the ${noun}'s current status; read the ${noun} first if you do not know it.`,
  ].join(' ');

  /** The service's refusal, with the allowed moves (and their labels) in the message; same code and details. */
  const explain = (error: InvalidTransitionError): CodedConflictError => {
    const { from, to, allowed } = error.details as TransitionDetails;
    const next =
      allowed.length === 0
        ? `${from} is a final state: it cannot move`
        : `From ${from} it can move to: ${allowed.map((target) => `${target} (${labelOf(from, target)}${blocked.has(target) ? ', not available to AI clients' : ''})`).join(', ')}`;
    return new CodedConflictError(error.code, `${error.message.replace(/\.$/, '')}. ${next}`, { from, to, allowed: [...allowed] });
  };

  type IdInput = z.output<z.ZodObject<Shape>>;
  const idKeys = Object.keys(id.shape);
  const inputSchema = id.extend({ status: machine.schema }).strict() as unknown as z.ZodType<IdInput & { status: S }>;

  return defineTool({
    name: `${domain}_change_status`,
    title: `Change a ${noun}'s status`,
    description: [description, generated].filter((part) => part !== undefined && part !== '').join(' '),
    inputSchema,
    outputSchema: output,
    annotations: { readOnlyHint: false, destructiveHint: options.destructive ?? false, idempotentHint: false },
    requires: options.requires ?? 'edit',
    handler: async (ctx, input) => {
      const idValue = Object.fromEntries(idKeys.map((key) => [key, (input as Record<string, unknown>)[key]])) as IdInput;
      if (subject) ctx.touched([subject.of(idValue)], subject.field);
      if (blocked.has(input.status)) {
        if (assertExists) await assertExists(idValue);
        // No other token can lift this, so not the generic FORBIDDEN hint ("ask an admin for a token ...").
        throw withNextStep(
          new ForbiddenError(`Moving a ${noun} to ${input.status} is not available to AI clients: ${blockedTargets?.reason ?? ''}`),
          'A person makes this move in the CMS; no token can make it through MCP.',
        );
      }
      try {
        return await changeStatus(idValue, input.status);
      } catch (error: unknown) {
        if (error instanceof InvalidTransitionError) throw explain(error);
        throw error;
      }
    },
  });
}
