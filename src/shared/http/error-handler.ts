import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { AppError, NotFoundError } from './errors';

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

const translate = (err: unknown): Translated => {
  if (err instanceof ZodError) {
    return envelope(400, 'VALIDATION_ERROR', 'Request validation failed', err.issues);
  }
  if (err instanceof AppError) return envelope(err.status, err.code, err.message);
  const parserError = bodyParserError(err);
  if (parserError) return parserError;
  console.error(err);
  return envelope(500, 'INTERNAL_ERROR', 'Internal server error');
};

export const errorHandler: ErrorRequestHandler = (err: unknown, _req, res, _next) => {
  const { status, body } = translate(err);
  res.status(status).json(body);
};
