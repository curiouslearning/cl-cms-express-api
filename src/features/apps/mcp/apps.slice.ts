import { childPointer, getAt, JsonPointerError, replaceAt } from '@/shared/json-pointer';
import { NotFoundError } from '@/shared/http/errors';
import { withNextStep } from '@/features/mcp';

/** The JSON type of a parsed JSON value. */
export type JsonType = 'object' | 'array' | 'string' | 'number' | 'boolean' | 'null';

export interface OutlineEntry {
  path: string;
  key: string;
  type: JsonType;
  bytes: number;
  count?: number;
}

/** The value at a pointer, whole, or (above the limit) an outline of its children (PIN P2, D16). */
export interface DocumentSlice {
  path: string;
  type: JsonType;
  bytes: number;
  limitBytes: number;
  truncated: boolean;
  data?: unknown;
  outline?: OutlineEntry[];
  count?: number;
  hint?: string;
}

/** At most this many children are listed in an outline; `count` gives the total. */
export const MAX_OUTLINE_ENTRIES = 1000;

/** What to call when a pointer names nothing in what `tool` reads. */
export const shorterPath = (tool: string): string => `Call ${tool} with a shorter path (or none) and take a path from its outline.`;

/** What to call when a path change names nothing (PIN P5: it replaces, never adds). */
export const NOTHING_TO_REPLACE =
  'Call app_contents_get to see what is there (an outline gives each part\'s path). A path change replaces a value that is already there: to add one, send the whole document as data.';

const typeOf = (value: unknown): JsonType =>
  value === null ? 'null' : Array.isArray(value) ? 'array' : (typeof value as 'object' | 'string' | 'number' | 'boolean');

/** Size as compact JSON in UTF-8: what the cap is measured on (PIN P2). */
export const jsonBytes = (value: unknown): number => Buffer.byteLength(JSON.stringify(value), 'utf8');

const childrenOf = (value: unknown): [string, unknown][] =>
  Array.isArray(value) ? value.map((child, index) => [String(index), child]) : typeOf(value) === 'object' ? Object.entries(value as object) : [];

const entryOf = (base: string, key: string, child: unknown, isArray: boolean): OutlineEntry => {
  const type = typeOf(child);
  const children = type === 'object' || type === 'array' ? childrenOf(child).length : undefined;
  return {
    path: childPointer(base, isArray ? Number(key) : key),
    key,
    type,
    bytes: jsonBytes(child),
    ...(children === undefined ? {} : { count: children }),
  };
};

const where = (path: string): string => (path === '' ? 'The whole document' : `The value at "${path}"`);

/** A missing value as NOT_FOUND with `nextStep`; anything else is rethrown. */
const pointerRefused = (error: unknown, nextStep: string): unknown =>
  error instanceof JsonPointerError ? withNextStep(new NotFoundError(error.message), nextStep) : error;

/**
 * The value `path` names in `document`, returned whole when its compact JSON fits in `limitBytes`, else left out with an
 * outline of its children and a hint to call `tool` again (PIN P2). A pointer that names nothing is NOT_FOUND, pointing
 * to a shorter path.
 */
export function sliceOf(document: unknown, path: string, limitBytes: number, tool = 'app_contents_get'): DocumentSlice {
  let value: unknown;
  try {
    value = getAt(document, path);
  } catch (error: unknown) {
    throw pointerRefused(error, shorterPath(tool));
  }
  const type = typeOf(value);
  const bytes = jsonBytes(value);
  if (bytes <= limitBytes) return { path, type, bytes, limitBytes, truncated: false, data: value };

  const children = childrenOf(value);
  const isArray = type === 'array';
  const outline = children.slice(0, MAX_OUTLINE_ENTRIES).map(([key, child]) => entryOf(path, key, child, isArray));
  const size = `${String(bytes)} bytes, above the ${String(limitBytes)}-byte limit, so data is left out`;
  let hint: string;
  if (outline.length === 0) {
    hint = `${where(path)} is ${size}. It is a single ${type} with no parts to read one at a time, so it cannot be read through MCP under the current limit.`;
  } else {
    const first = outline[0]?.path ?? '';
    // T008 (QA 4): an array's other items can be named by index; an object's other keys can't be found through MCP.
    const listed = `The outline lists the first ${String(outline.length)} of ${String(children.length)}`;
    let more = '';
    if (children.length > outline.length) {
      more = isArray
        ? ` ${listed} items; any other one can be read by its index (0 to ${String(children.length - 1)}).`
        : ` ${listed} keys; the other keys can't be listed through MCP.`;
    }
    hint = `${where(path)} is ${size}. Call ${tool} again with path set to one of the outline's paths (for example "${first}") to read that part.${more}`;
  }
  return { path, type, bytes, limitBytes, truncated: true, outline, count: children.length, hint };
}

/**
 * A copy of `document` with the value at `path` replaced (PIN P5): the value must already be there. A pointer that names
 * nothing is NOT_FOUND, saying what is there instead.
 */
export function replacedIn(document: Record<string, unknown>, path: string, value: unknown): Record<string, unknown> {
  try {
    // `path` is never "" here (the input refuses it), so the result is still the document object.
    return replaceAt(document, path, value) as Record<string, unknown>;
  } catch (error: unknown) {
    throw pointerRefused(error, NOTHING_TO_REPLACE);
  }
}
