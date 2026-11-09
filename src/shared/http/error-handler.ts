import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { AppError, NotFoundError } from './errors';
import { createLogger, errorFields, loggerOf, type Logger } from './logging';

export interface ErrorBody {
  error: { code: string; message: string; details?: unknown };
}

interface Translated {
  status: number;
  body: ErrorBody;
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

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new NotFoundError(`Route ${req.method} ${req.path} not found`));
};

/** Used when no request logger is attached (e.g. a bare router in a unit scenario). */
const fallbackLogger = createLogger({ level: 'error' });

const translate = (err: unknown, log: Logger): Translated => {
  if (err instanceof ZodError) {
    return envelope(400, 'VALIDATION_ERROR', 'Request validation failed', err.issues);
  }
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
