import type { ZodError } from 'zod';
import { AppError, type ValidationIssue } from '@/shared/http/errors';

export const TOOL_ERROR_CODES = ['VALIDATION', 'NOT_FOUND', 'CONFLICT', 'REFERENCED', 'FORBIDDEN', 'INTERNAL'] as const;
export type ToolErrorCode = (typeof TOOL_ERROR_CODES)[number];

/** What `callTool` answers when a tool cannot do what it was asked: the client gets this, never a thrown error. */
export interface ToolError {
  isError: true;
  code: ToolErrorCode;
  /** The reason, then one sentence on what to do next. */
  message: string;
  /** Zod issues, usages, conflicts: whatever the failing code attached. */
  details?: unknown;
}

/** One next-step sentence per code, appended to the reason so a model knows how to continue. */
const HINTS: Record<ToolErrorCode, string> = {
  VALIDATION: 'Fix the input named in the message or details and call the tool again.',
  NOT_FOUND: 'Check the id, key or name (list the assets first to find it) and call the tool again.',
  CONFLICT: 'Read the current state, resolve the conflict, then call the tool again (a dry run shows what would change).',
  REFERENCED: 'Look up where it is used with the usages tool for this asset type, remove those references, then call the tool again.',
  FORBIDDEN: 'List the tools this token can call and use one of those, or ask an admin for a token with the permission it needs.',
  INTERNAL: 'Try once more; if it fails again, report the time of the call to the CMS team.',
};

/** Shown for every failure the tool did not expect: the cause stays in the log, never in the answer. */
export const INTERNAL_REASON = 'The tool failed unexpectedly.';

/** `AppError.code` to tool error code. A 409 with its own code (a coded conflict) is a `CONFLICT`. */
const CODES: Record<string, ToolErrorCode> = {
  VALIDATION_ERROR: 'VALIDATION',
  BAD_REQUEST: 'VALIDATION',
  UNSUPPORTED_MEDIA_TYPE: 'VALIDATION',
  PAYLOAD_TOO_LARGE: 'VALIDATION',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  REFERENCED: 'REFERENCED',
  FORBIDDEN: 'FORBIDDEN',
  UNAUTHENTICATED: 'FORBIDDEN',
};

/** `nextStep` replaces the code's hint; `null` leaves the reason alone (it already says what to do). */
const withHint = (code: ToolErrorCode, reason: string, nextStep: string | null = HINTS[code]): string => {
  const trimmed = reason.trim().replace(/[.\s]+$/, '');
  return nextStep === null ? `${trimmed}.` : `${trimmed}. ${nextStep}`;
};

export const toolError = (code: ToolErrorCode, reason: string, details?: unknown, nextStep?: string | null): ToolError => ({
  isError: true,
  code,
  message: withHint(code, reason, nextStep),
  ...(details === undefined ? {} : { details }),
});

const NEXT_STEP = Symbol('mcp.nextStep');

/**
 * Gives a thrown `AppError` its own next-step sentence in place of its code's generic hint, for an error where that
 * hint would mislead (a CONFLICT whose cure is another tool, a FORBIDDEN no other token can lift). `null`: no next
 * step is appended, the reason already says what to do. The error is returned, so `throw withNextStep(new X(...), s)`.
 */
export function withNextStep<E extends AppError>(error: E, nextStep: string | null): E {
  Object.defineProperty(error, NEXT_STEP, { value: nextStep, enumerable: false });
  return error;
}

const nextStepOf = (error: AppError): string | null | undefined =>
  (error as unknown as Partial<Record<typeof NEXT_STEP, string | null>>)[NEXT_STEP];

/** The error a caller without permission for the named tool gets, whether or not the tool exists (no probing). */
export const forbiddenTool = (): ToolError =>
  toolError('FORBIDDEN', 'No tool with this name is available to this token');

export const unknownTool = (name: string): ToolError => toolError('NOT_FOUND', `There is no tool named "${name}"`);

export const invalidInput = (error: ZodError): ToolError =>
  toolError('VALIDATION', 'The input does not match the tool schema', error.issues.map(({ path, message }) => ({ path, message })));

/** U+0000 in a tool's input (Git Issue #149): Postgres text cannot hold it, so the tool is not called. */
export const nulInput = (issues: readonly ValidationIssue[]): ToolError =>
  toolError('VALIDATION', 'The input contains the NUL character (U+0000), which text cannot hold', issues);

/**
 * Maps a thrown value. `cause` is set when the answer is `INTERNAL`, so the caller can log it: that is a failure
 * nobody planned for (a bug, an outage, an error that has no tool code, a `ZodError` from inside a handler: only the
 * registry's own input parse produces `VALIDATION` from a schema).
 */
export function mapThrown(error: unknown): { error: ToolError; cause?: unknown } {
  if (error instanceof AppError) {
    const known = CODES[error.code] ?? (error.status === 409 ? 'CONFLICT' : undefined);
    if (known) return { error: toolError(known, error.message, error.details, nextStepOf(error)) };
  }
  return { error: toolError('INTERNAL', INTERNAL_REASON), cause: error };
}
