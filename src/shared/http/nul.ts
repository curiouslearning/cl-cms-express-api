// U+0000 in text input (Git Issue #149). Postgres text cannot hold it ("invalid byte sequence for encoding UTF8: 0x00"),
// so text that holds it is refused before any route, tool or query sees it: REST through `refuseNul` in every mount's
// chain (`src/app.ts`) and `parseMultipart` for multipart bodies, MCP in the tool registry, OAuth in its own schemas.
import type { RequestHandler } from 'express';
import { ValidationError, type ValidationIssue } from './errors';

const NUL = '\u0000';

/** A string that holds U+0000. */
export const NUL_MESSAGE = 'Must not contain the NUL character (U+0000)';
/** An object with a key that holds U+0000 (the issue names the object). */
export const NUL_KEY_MESSAGE = 'A key must not contain the NUL character (U+0000)';
/** A multipart file whose name holds U+0000 (the issue names its field). */
export const NUL_FILE_NAME_MESSAGE = 'A file name must not contain the NUL character (U+0000)';
/** The refusal of a body (JSON or multipart) that holds U+0000. */
export const NUL_IN_BODY = 'The request body cannot contain the NUL character (U+0000)';
/** The most places one refusal names, so a body full of NULs cannot make a large answer. */
export const MAX_NUL_PLACES = 20;

export const hasNul = (text: string): boolean => text.includes(NUL);

interface Place {
  value: unknown;
  parent: Place | undefined;
  key: string | number | undefined;
}

const pathOf = (place: Place): (string | number)[] => {
  const path: (string | number)[] = [];
  for (let at: Place | undefined = place; at?.key !== undefined; at = at.parent) path.push(at.key);
  return path.reverse();
};

/**
 * Where `value` holds U+0000: each string that holds it, and each object with a key that holds it, as a validation
 * issue whose path is relative to `value` (as a schema parse of `value` would give it), in document order, at most
 * `limit`. The walk keeps its own stack, so the deepest JSON a parser accepts cannot exhaust the call stack.
 */
export function findNul(value: unknown, limit = MAX_NUL_PLACES): ValidationIssue[] {
  const found: ValidationIssue[] = [];
  const stack: Place[] = [{ value, parent: undefined, key: undefined }];
  for (let place = stack.pop(); place !== undefined && found.length < limit; place = stack.pop()) {
    const current = place.value;
    if (typeof current === 'string') {
      if (hasNul(current)) found.push({ path: pathOf(place), message: NUL_MESSAGE });
    } else if (Array.isArray(current)) {
      const items: readonly unknown[] = current;
      // Pushed last to first, so they are taken first to last.
      for (let i = items.length - 1; i >= 0; i -= 1) stack.push({ value: items[i], parent: place, key: i });
    } else if (typeof current === 'object' && current !== null) {
      const entries = Object.entries(current as Record<string, unknown>);
      if (entries.some(([key]) => hasNul(key))) found.push({ path: pathOf(place), message: NUL_KEY_MESSAGE });
      for (const [key, inner] of entries.reverse()) stack.push({ value: inner, parent: place, key });
    }
  }
  return found;
}

/** `%00` in the raw path: Express decodes it into U+0000 in route parameters, and Node refuses a raw NUL byte. */
const ESCAPED_NUL = /%00/;

/**
 * Refuses a request whose URL path, query (keys and values) or JSON body holds U+0000 with `400 VALIDATION_ERROR`:
 * the message names the part, `details` the places in it. Mounted after a mount's guards and body parser.
 */
export function refuseNul(): RequestHandler {
  return (req, _res, next) => {
    if (ESCAPED_NUL.test(req.originalUrl.split('?')[0] ?? '')) {
      throw new ValidationError('The URL path cannot contain the NUL character (U+0000)', [{ path: [], message: NUL_MESSAGE }]);
    }
    const inQuery = findNul(req.query);
    if (inQuery.length > 0) throw new ValidationError('The query string cannot contain the NUL character (U+0000)', inQuery);
    const inBody = findNul(req.body);
    if (inBody.length > 0) throw new ValidationError(NUL_IN_BODY, inBody);
    next();
  };
}
