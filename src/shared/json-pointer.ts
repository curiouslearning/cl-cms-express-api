/**
 * JSON Pointers (RFC 6901) over parsed JSON: parse one, read the value it names, replace that value (CLT-158, D16).
 * No `-` (append) segment and no adding: a pointer names a value that is already there. PIN P7: a shared helper with no
 * new dependency; `apps.definition.ts` keeps its own small pointer builders.
 */

/** Why a pointer was refused: not a pointer at all, or no value where it points. */
export type JsonPointerProblem = 'malformed' | 'missing';

export class JsonPointerError extends Error {
  constructor(
    message: string,
    /** The pointer as given. */
    readonly pointer: string,
    readonly problem: JsonPointerProblem,
  ) {
    super(message);
    this.name = 'JsonPointerError';
  }
}

/** An array index: `0`, or digits without a leading zero (RFC 6901 §4). */
const INDEX = /^(0|[1-9][0-9]*)$/;

const isContainer = (value: unknown): value is Record<string, unknown> | unknown[] => typeof value === 'object' && value !== null;

const kindOf = (value: unknown): string => (value === null ? 'null' : Array.isArray(value) ? 'an array' : `a ${typeof value}`);

/** One key as a pointer segment: `~` → `~0`, `/` → `~1`. */
export const escapeSegment = (key: string): string => key.replaceAll('~', '~0').replaceAll('/', '~1');

/** `base` plus one key or index. */
export const childPointer = (base: string, segment: string | number): string =>
  `${base}/${typeof segment === 'number' ? String(segment) : escapeSegment(segment)}`;

/** Whether `text` is a JSON pointer: empty (the whole document), or `/`-separated segments with only `~0`/`~1` escapes. */
export const isJsonPointer = (text: string): boolean => text === '' || (text.startsWith('/') && !/~(?![01])/.test(text));

/** The pointer's segments, unescaped (`''` → `[]`). Throws a `malformed` `JsonPointerError` for anything else. */
export function parsePointer(pointer: string): string[] {
  if (!isJsonPointer(pointer)) {
    const reason = pointer.startsWith('/') || pointer === '' ? '"~" must be followed by 0 or 1' : 'it must be empty or start with "/"';
    throw new JsonPointerError(`"${pointer}" is not a JSON pointer: ${reason}`, pointer, 'malformed');
  }
  if (pointer === '') return [];
  // `~1` first, then `~0` (RFC 6901 §4), so `~01` becomes `~1`, not `/`.
  return pointer.slice(1).split('/').map((segment) => segment.replaceAll('~1', '/').replaceAll('~0', '~'));
}

/** Where the walk is: the container and the pointer to it, for messages. */
const where = (at: string): string => (at === '' ? 'the document' : `the value at "${at}"`);

/**
 * The child of `container` named by `segment`, or a `missing` error saying what is there instead. Only own keys count,
 * so `constructor` or `__proto__` never reach the prototype.
 */
function childOf(container: unknown, segment: string, at: string, pointer: string): { key: string | number; value: unknown } {
  const missing = (detail: string): JsonPointerError => new JsonPointerError(`No value at "${pointer}": ${detail}`, pointer, 'missing');
  if (!isContainer(container)) throw missing(`${where(at)} is ${kindOf(container)}, not an object or an array`);
  if (Array.isArray(container)) {
    if (segment === '-') throw missing(`"-" (past the end of an array) is not supported: name an existing index of ${where(at)}`);
    const count = container.length;
    const range = count === 0 ? 'it is empty' : `its indices are 0 to ${String(count - 1)}`;
    if (!INDEX.test(segment)) throw missing(`"${segment}" is not an index of ${where(at)}, an array (${range})`);
    const index = Number(segment);
    if (index >= count) throw missing(`${where(at)} is an array of ${String(count)} item${count === 1 ? '' : 's'} (${range})`);
    return { key: index, value: container[index] };
  }
  if (!Object.hasOwn(container, segment)) throw missing(`${where(at)} has no key "${segment}"`);
  return { key: segment, value: container[segment] };
}

/** The value `pointer` names in `document` (`''` = the document). Throws a `JsonPointerError` when it names none. */
export function getAt(document: unknown, pointer: string): unknown {
  let value = document;
  let at = '';
  for (const segment of parsePointer(pointer)) {
    value = childOf(value, segment, at, pointer).value;
    at = childPointer(at, segment);
  }
  return value;
}

/**
 * A copy of `document` with the value at `pointer` replaced by `value` (`''` replaces the whole document). The value
 * must already be there: nothing is added. Only the containers on the way are copied; `document` is never changed.
 */
export function replaceAt(document: unknown, pointer: string, value: unknown): unknown {
  const segments = parsePointer(pointer);
  const replace = (node: unknown, depth: number, at: string): unknown => {
    if (depth === segments.length) return value;
    const segment = segments[depth] ?? '';
    const child = childOf(node, segment, at, pointer);
    const replaced = replace(child.value, depth + 1, childPointer(at, segment));
    if (Array.isArray(node)) {
      const copy: unknown[] = [...(node as unknown[])];
      copy[child.key as number] = replaced;
      return copy;
    }
    // A plain copy, then the key defined as data: assigning would run the `__proto__` setter for that key.
    const copy: Record<string, unknown> = { ...(node as Record<string, unknown>) };
    Object.defineProperty(copy, child.key, { value: replaced, writable: true, enumerable: true, configurable: true });
    return copy;
  };
  return replace(document, 0, '');
}
