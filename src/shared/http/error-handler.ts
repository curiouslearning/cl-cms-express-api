import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { AppError, NotFoundError, OAuthError } from './errors';
import { createLogger, errorFields, loggerOf, type Logger } from './logging';

export interface ErrorBody {
  error: { code: string; message: string; details?: unknown };
}

/** RFC 6749 §5.2: the body OAuth endpoints answer with (see `OAuthError`). */
export interface OAuthErrorBody {
  error: string;
  error_description: string;
}

interface Translated {
  status: number;
  body: ErrorBody | OAuthErrorBody;
}

const envelope = (status: number, code: string, message: string, details?: unknown): Translated => ({
  status,
  body: { error: details === undefined ? { code, message } : { code, message, details } },
});

/** Errors raised by Express's JSON body parser carry a `type` describing what went wrong. */
const BODY_PARSER_ERRORS: Record<string, Translated> = {
  'entity.parse.failed': envelope(400, 'MALFORMED_JSON', 'Malformed JSON body'),
  'entity.too.large': envelope(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large'),
  'charset.unsupported': envelope(415, 'UNSUPPORTED_MEDIA_TYPE', 'Unsupported request body charset'),
  'encoding.unsupported': envelope(415, 'UNSUPPORTED_MEDIA_TYPE', 'Unsupported request body encoding'),
};

const bodyParserError = (err: unknown): Translated | undefined => {
  if (typeof err !== 'object' || err === null || !('type' in err)) return undefined;
  const { type } = err;
  return typeof type === 'string' ? BODY_PARSER_ERRORS[type] : undefined;
};

const typeOf = (err: object): string | undefined => {
  const type: unknown = 'type' in err ? err.type : undefined;
  return typeof type === 'string' ? type : undefined;
};

/** `type`s raw-body and body-parser give to a body that cannot be read (status 400). */
const BODY_READ_TYPES = new Set(['request.aborted', 'request.size.invalid', 'stream.encoding.set', 'stream.not.readable']);

const CLIENT_ERROR_CODES: Record<number, string> = {
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  429: 'TOO_MANY_REQUESTS',
};

interface ExposedClientError {
  status: number;
  type: string | undefined;
  message: string;
}

/** An http-errors style 4xx whose `expose` flag says it is safe to show the client. */
const exposedClientError = (err: unknown): ExposedClientError | undefined => {
  if (typeof err !== 'object' || err === null) return undefined;
  const status: unknown = 'status' in err ? err.status : undefined;
  const expose: unknown = 'expose' in err ? err.expose : undefined;
  if (typeof status !== 'number' || status < 400 || status > 499 || expose !== true) return undefined;
  const message = 'message' in err && typeof err.message === 'string' ? err.message : 'Bad request';
  return { status, type: typeOf(err), message };
};

/**
 * body-parser raises a 400 with no `type` when a body fails to decompress or has trailing bytes, and raw-body one
 * for an aborted or size-mismatched read: the client's mistake, not a server fault. Any other exposed 4xx (from
 * other middleware) keeps its own status under a generic code.
 */
const clientError = ({ status, type, message }: ExposedClientError, log: Logger): Translated => {
  if (status === 400 && (type === undefined || BODY_READ_TYPES.has(type))) {
    // Only the error's type is logged: the message and body can echo request content.
    log.warn('unreadable request body', { reason: type ?? 'body.unreadable' });
    return envelope(400, 'MALFORMED_BODY', 'The request body could not be read');
  }
  return envelope(status, status === 400 ? 'BAD_REQUEST' : (CLIENT_ERROR_CODES[status] ?? 'CLIENT_ERROR'), message);
};

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new NotFoundError(`Route ${req.method} ${req.path} not found`));
};

/** Used when no request logger is attached (e.g. a bare router in a unit scenario). */
const fallbackLogger = createLogger({ level: 'error' });

const translate = (err: unknown, log: Logger): Translated => {
  if (err instanceof ZodError) {
    return envelope(400, 'VALIDATION_ERROR', 'Request validation failed', err.issues);
  }
  if (err instanceof OAuthError) return { status: err.status, body: { error: err.code, error_description: err.message } };
  if (err instanceof AppError) {
    // A server-side AppError that carries log fields says nothing to the client beyond its code, so the log is where
    // it is found. The fields are nested, so they can never overwrite `err`, `code` or the request id. Expected 5xx
    // errors without fields (a 503) are not logged here: the request line already is.
    if (err.status >= 500 && err.logFields !== undefined) {
      log.error('request failed', { ...errorFields(err, false), code: err.code, fields: err.logFields });
    }
    return envelope(err.status, err.code, err.message, err.details);
  }
  const parserError = bodyParserError(err);
  if (parserError) return parserError;
  const exposed = exposedClientError(err);
  if (exposed) return clientError(exposed, log);
  // Express decodes route params; a malformed escape (e.g. "%E0%A4%A") is the client's mistake, and anonymous
  // callers must not be able to fill the error log with it.
  if (err instanceof URIError) {
    // The message quotes the undecodable parameter (it can be a preview token), so it is never logged.
    log.warn('malformed URL encoding', { reason: 'URIError' });
    return envelope(400, 'BAD_REQUEST', 'Malformed percent-encoding in the URL');
  }
  log.error('unexpected error', errorFields(err, false));
  return envelope(500, 'INTERNAL_ERROR', 'Internal server error');
};

export const errorHandler: ErrorRequestHandler = (err: unknown, req, res, _next) => {
  const { status, body } = translate(err, loggerOf(req, fallbackLogger));
  res.status(status).json(body);
};
