import { randomUUID } from 'node:crypto';
import { DrizzleQueryError } from 'drizzle-orm';
import type { Request, RequestHandler } from 'express';
import { findCurrentUser } from '@/shared/auth/auth';

export const LOG_LEVELS = ['debug', 'info', 'warn', 'error', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];
type WritableLevel = Exclude<LogLevel, 'silent'>;

const RANK: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };

export type LogFields = Record<string, unknown>;

export interface Logger {
  debug: (msg: string, fields?: LogFields) => void;
  info: (msg: string, fields?: LogFields) => void;
  warn: (msg: string, fields?: LogFields) => void;
  error: (msg: string, fields?: LogFields) => void;
  /** A logger that adds `fields` to every line (e.g. the request id). */
  child: (fields: LogFields) => Logger;
}

const SECRETS: [RegExp, string][] = [
  // JWTs (Firebase ID tokens): header `{"…` is always `eyJ` in base64url. Matched whole, however short each segment.
  [/eyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]*\.[A-Za-z0-9_-]*/g, '[redacted-jwt]'],
  // Personal access tokens: never log any part of them (the POC logged a prefix).
  [/crmcp_[0-9a-z]+/gi, 'crmcp_[redacted]'],
  // Preview capability tokens in URLs: any case (Express routing is case-insensitive) and any characters up to
  // the next separator, so encoded or malformed tokens are hidden too.
  [/\/api\/previews\/[^/\s"'?#]*/gi, '/api/previews/[redacted]'],
];

/** Defense in depth: any run of 32+ base64url characters looks like a token (previews use 43). */
const TOKEN_SHAPED = /[A-Za-z0-9_-]{32,}/g;
/** Ids are UUIDs, which are 36 base64url characters; they are not secrets and must stay readable. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The shape `contentSlugSchema` and `languageCodeSchema` accept. Paths may carry long slugs; a random 43-character
 * base64url token has this shape with probability about (37/64)^43, roughly 6e-11.
 */
const SLUG = /^[a-z0-9][a-z0-9-]*$/;

/** An MCP tool name (`NAME` in `mcp.registry.ts`): snake_case, at most 64 characters. */
const TOOL_NAME = /^[a-z][a-z0-9_]{0,63}$/;

const redactSecrets = (text: string): string =>
  SECRETS.reduce((current, [pattern, replacement]) => current.replace(pattern, replacement), text);

/** The explicit secrets, then every token-shaped run except UUIDs (and, in paths, content slugs). */
const redactText = (text: string, inPath = false): string =>
  redactSecrets(text).replace(TOKEN_SHAPED, (run) => (UUID.test(run) || (inPath && SLUG.test(run)) ? run : '[redacted]'));

/**
 * Fields with a known shape. `reqId` is validated by `requestLogger` (an incoming id must match `REQUEST_ID`, else
 * a UUID is used), so only the explicit secret patterns apply: W3C trace ids and similar must stay readable.
 * `path` is a request path from `redactPath`, where long slugs stay readable; so is `appKey`.
 */
const FIELD_RULES: Record<string, (text: string) => string> = {
  reqId: redactSecrets,
  // A sign-in body's ID token: hidden whole, whatever it holds (spec 012).
  idToken: () => '[redacted]',
  path: (text) => redactText(text, true),
  // A language app key (`<engine>:<book>`) in an MCP write line (CLT-236): its slugs may be 64 characters long.
  appKey: (text) => redactText(text, true),
  // An MCP tool name (`mcp tool write`, `denied`, `failed`; Git Issue #55): names are checked against the registry's
  // name rule, so one of 32+ characters stays readable. Anything else in the field is redacted as other text is.
  tool: (text) => (TOOL_NAME.test(text) ? redactSecrets(text) : redactText(text)),
};

/** Decoding passes before giving up on a path that keeps changing (double, triple … encoding). */
const MAX_DECODE_PASSES = 64;

const ESCAPE_RUN = /(?:%[0-9A-Fa-f]{2})+/g;
const ASCII_ESCAPE = /%([0-7][0-9A-Fa-f])/g;

/** Decodes one run of escapes; an invalid UTF-8 run still decodes its ASCII escapes. */
const decodeRun = (run: string): string => {
  try {
    return decodeURIComponent(run);
  } catch {
    return run.replace(ASCII_ESCAPE, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
  }
};

/** Shown instead of a path that is still changing after `MAX_DECODE_PASSES`: fail closed. */
export const UNDECODABLE_PATH = '[redacted: path encoded too deeply]';

/**
 * Redacts a request path. Every valid escape is decoded, wherever it is (a malformed escape such as `%ZZ` or a
 * lone `%E0` stays raw without stopping its neighbours from decoding), repeatedly until the path is stable, so
 * `%252F` separators and tokens encoded many levels deep are seen. Repeated slashes are collapsed before the
 * secret patterns run. A path still changing after the last pass is replaced whole.
 */
export function redactPath(raw: string): string {
  let current = raw;
  for (let pass = 0; ; pass += 1) {
    const next = current.replace(ESCAPE_RUN, decodeRun);
    if (next === current) break;
    if (pass + 1 >= MAX_DECODE_PASSES) return UNDECODABLE_PATH;
    current = next;
  }
  return redactText(current.replace(/\/{2,}/g, '/'), true);
}

/** Hides secrets in every string of a value, recursively. */
export function redact(value: unknown): unknown {
  if (typeof value === 'string') return redactText(value);
  if (Array.isArray(value)) return value.map(redact);
  // An error in any field is logged as `errorFields` gives it, so a database error never shows its message (Git Issue #149).
  if (value instanceof Error) return redact(errorFields(value, false)['err']);
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => {
        const rule = FIELD_RULES[key];
        if (rule && typeof inner === 'string') return [key, rule(inner)];
        // Several app keys in one write line: each gets the rule. Other fields' lists keep the default redaction.
        if (rule && key === 'appKey' && Array.isArray(inner)) return [key, inner.map((item) => (typeof item === 'string' ? rule(item) : redact(item)))];
        return [key, redact(inner)];
      }),
    );
  }
  return value;
}

/** The pg driver's error (named after the protocol message, `error`) and the fields the server sends with it. */
interface DriverError extends Error {
  severity?: unknown;
  routine?: unknown;
  code?: unknown;
  table?: unknown;
  column?: unknown;
  constraint?: unknown;
}

const isDriverError = (value: unknown): value is DriverError =>
  value instanceof Error && (typeof (value as DriverError).severity === 'string' || typeof (value as DriverError).routine === 'string');

/**
 * An error from the database driver or the query builder. The builder's message quotes the statement with its
 * parameters (emails, asset text), and a driver's message or detail can quote a value, so neither is ever logged. The
 * driver's own errors carry a `severity` or a `routine`; the builder wraps them (and connection failures) in
 * `DrizzleQueryError`, which never sets its own name in drizzle-orm 0.45 (so it reads `Error`, Git Issue #149): it is
 * recognised by its class, and any error by a driver error as its cause.
 */
const isDatabaseError = (error: Error): boolean =>
  error instanceof DrizzleQueryError || error.name === 'DrizzleQueryError' || error.name === 'DatabaseError' || isDriverError(error) || isDriverError(error.cause);

/** What identifies a database failure without any value: the SQLSTATE code, the routine and the names involved. */
const DRIVER_FIELDS = ['code', 'routine', 'table', 'column', 'constraint'] as const;

const databaseFields = (error: Error): LogFields => {
  const driver = isDriverError(error) ? error : isDriverError(error.cause) ? error.cause : undefined;
  const fields: LogFields = { name: error instanceof DrizzleQueryError ? 'DrizzleQueryError' : error.name };
  for (const field of DRIVER_FIELDS) {
    const value = driver?.[field];
    if (typeof value === 'string') fields[field] = value;
  }
  // No driver error (a connection failure the builder wrapped): the error's or its cause's own code, such as ECONNREFUSED.
  const code = (error as { code?: unknown }).code ?? (error.cause as { code?: unknown } | undefined)?.code;
  if (fields['code'] === undefined && typeof code === 'string') fields['code'] = code;
  return fields;
};

/** A stack without its message lines: from the first `    at ` frame on (nothing when there is none). */
const framesOf = (stack: string): string => {
  const first = stack.search(/^\s+at /m);
  return first < 0 ? '' : stack.slice(first);
};

/**
 * Errors become `{ name, message }`; a database error becomes its name, SQLSTATE `code`, `routine`, `table`, `column`
 * and `constraint` (those it has), never a message, detail or parameter (Git Issue #149). The stack only at debug level.
 */
export const errorFields = (error: unknown, withStack: boolean): LogFields => {
  if (!(error instanceof Error)) return { err: { message: String(error) } };
  const stack = withStack && error.stack ? { stack: error.stack } : {};
  if (isDatabaseError(error)) {
    // The stack's first line(s) repeat the message, which is never logged for these errors: keep the frames only.
    const frames = withStack && error.stack ? { stack: framesOf(error.stack) } : {};
    return { err: { ...databaseFields(error), ...frames } };
  }
  return { err: { name: error.name, message: error.message, ...stack } };
};

export interface LoggerOptions {
  level?: LogLevel;
  /** Where a finished JSON line goes (default: stdout). */
  write?: (line: string) => void;
  now?: () => Date;
}

/** JSON lines, one per call: `{ time, level, msg, ...fields }`, redacted. */
export function createLogger({
  level = 'info',
  write = (line) => process.stdout.write(`${line}\n`),
  now = () => new Date(),
}: LoggerOptions = {}): Logger {
  const build = (base: LogFields): Logger => {
    const at =
      (lineLevel: WritableLevel) =>
      (msg: string, fields: LogFields = {}): void => {
        if (RANK[lineLevel] < RANK[level]) return;
        write(JSON.stringify(redact({ time: now().toISOString(), level: lineLevel, msg, ...base, ...fields })));
      };
    return {
      debug: at('debug'),
      info: at('info'),
      warn: at('warn'),
      error: at('error'),
      child: (fields) => build({ ...base, ...fields }),
    };
  };
  return build({});
}

const REQUEST_ID = /^[A-Za-z0-9._-]{1,64}$/;
const LOGGER_KEY = Symbol('logger');
type RequestWithLogger = Request & { [LOGGER_KEY]?: Logger };

/** The request's child logger (with its request id), or `fallback` outside a logged request. */
export const loggerOf = (req: Request, fallback: Logger): Logger => (req as RequestWithLogger)[LOGGER_KEY] ?? fallback;

/**
 * Assigns a request id (a valid incoming `X-Request-Id`, else a UUID), echoes it, and logs one line
 * when the response finishes: method, path without query string, status, duration, user, credential.
 * Headers and query strings are never logged.
 */
export function requestLogger(logger: Logger, now: () => number = () => performance.now()): RequestHandler {
  return (req, res, next) => {
    const incoming = req.header('x-request-id');
    const reqId = incoming && REQUEST_ID.test(incoming) ? incoming : randomUUID();
    res.setHeader('X-Request-Id', reqId);
    const log = logger.child({ reqId });
    (req as RequestWithLogger)[LOGGER_KEY] = log;
    const started = now();
    res.on('finish', () => {
      const user = findCurrentUser(req);
      const fields = {
        method: req.method,
        path: redactPath(req.originalUrl.split('?')[0] ?? ''),
        status: res.statusCode,
        ms: Math.round((now() - started) * 10) / 10,
        user: user?.email ?? null,
        credential: user?.credential ?? null,
      };
      if (res.statusCode >= 500) log.error('request completed', fields);
      else log.info('request completed', fields);
    });
    next();
  };
}
