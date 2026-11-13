export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    /** Sent as `error.details` when present (validation issues). */
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
  }

  /**
   * Server-side context for the error log, never sent to the client. Only a 5xx error that sets it is logged by the
   * error handler (as `request failed`, with these under `fields`); an expected 5xx such as a 503 is not.
   */
  readonly logFields?: Readonly<Record<string, string>>;
}

/** A request that is well-formed but breaks a business rule about its input. */
export class BadRequestError extends AppError {
  constructor(message: string) {
    super(400, 'BAD_REQUEST', message);
  }
}

/** One invalid input, in the shape of a Zod issue's essentials. */
export interface ValidationIssue {
  path: (string | number)[];
  message: string;
}

/**
 * Input that is well-formed but refers to something that does not exist or does not fit (e.g. an unknown language
 * code). Same code and `details` shape as a schema validation failure, so clients handle both alike.
 */
export class ValidationError extends AppError {
  constructor(message: string, details: ValidationIssue[]) {
    super(400, 'VALIDATION_ERROR', message, details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Authentication required') {
    super(401, 'UNAUTHENTICATED', message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'You do not have permission to perform this action') {
    super(403, 'FORBIDDEN', message);
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Resource not found') {
    super(404, 'NOT_FOUND', message);
  }
}

export class ConflictError extends AppError {
  constructor(message: string) {
    super(409, 'CONFLICT', message);
  }
}

/**
 * A 409 for a create whose text already exists in the language. Same status and code as `ConflictError`; callers that
 * can skip a duplicate (the template seeding) catch this and nothing else.
 */
export class DuplicateError extends ConflictError {}

/** A 409 whose code names the conflict (e.g. `SCHEMA_REVISION_CONFLICT`), with `details` the client acts on. */
export class CodedConflictError extends AppError {
  constructor(code: string, message: string, details?: unknown) {
    super(409, code, message, details);
  }
}

/**
 * 409 `REFERENCED` (spec 017, contract §7.2): the grapheme, sound or word is referenced by live content versions;
 * `details.contentCount` = how many distinct contents.
 */
export class ReferencedError extends AppError {
  constructor(what: string, contentCount: number) {
    super(409, 'REFERENCED', `${what} is used by ${String(contentCount)} content${contentCount === 1 ? '' : 's'}; see its usages`, {
      contentCount,
    });
  }
}

/**
 * 422: the request is well-formed, but what it refers to cannot be processed (a content document that does not match
 * its schema, a schema that cannot be fetched). The code names the reason.
 */
export class UnprocessableEntityError extends AppError {
  constructor(code: string, message: string, details?: unknown) {
    super(422, code, message, details);
  }
}

export class PayloadTooLargeError extends AppError {
  constructor(message = 'Request body is too large') {
    super(413, 'PAYLOAD_TOO_LARGE', message);
  }
}

export class UnsupportedMediaTypeError extends AppError {
  constructor(message = 'Unsupported request body type') {
    super(415, 'UNSUPPORTED_MEDIA_TYPE', message);
  }
}

export class TooManyRequestsError extends AppError {
  constructor(message = 'Too many requests. Retry later') {
    super(429, 'TOO_MANY_REQUESTS', message);
  }
}

/** 503: a service the request depends on (e.g. Google's sign-in keys) cannot be reached. Retrying later may work. */
export class ServiceUnavailableError extends AppError {
  constructor(message = 'A required service is unavailable. Retry later') {
    super(503, 'SERVICE_UNAVAILABLE', message);
  }
}

/**
 * An OAuth 2.0 protocol error (RFC 6749 §5.2, RFC 7591 §3.2.2, RFC 7009): `code` is the OAuth `error` value
 * (`invalid_grant`, `invalid_client`, ...). The error handler answers `{ error, error_description }`, the shape OAuth
 * clients parse, instead of the CMS envelope.
 */
export class OAuthError extends AppError {
  constructor(code: string, description: string, status = 400) {
    super(status, code, description);
  }
}
