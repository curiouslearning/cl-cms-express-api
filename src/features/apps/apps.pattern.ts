// Pattern checks for schema definitions (contract §3.3, research R9): compile as Ajv 2020 does (`u` flag), at most
// 512 characters, and a conservative static check against catastrophic backtracking (ReDoS). No dependency.

export const MAX_PATTERN_LENGTH = 512;

export type PatternCheck = { ok: true } | { ok: false; code: 'PATTERN_INVALID' | 'PATTERN_UNSAFE'; reason: string };

/** What a group holds, anywhere inside it (nested groups included). */
interface Frame {
  /** A quantifier with an upper bound above 1. */
  repeats: boolean;
  /** An alternation `|`. */
  alternates: boolean;
}

/** The upper bound of the quantifier at `i`, its length, or undefined when there is no quantifier there. */
function quantifierAt(pattern: string, i: number): { upper: number; length: number } | undefined {
  const c = pattern.charAt(i);
  let upper: number;
  let length: number;
  if (c === '*' || c === '+') {
    upper = Number.POSITIVE_INFINITY;
    length = 1;
  } else if (c === '?') {
    upper = 1;
    length = 1;
  } else if (c === '{') {
    const match = /^\{(\d+)(,(\d*))?\}/.exec(pattern.slice(i));
    if (!match) return undefined;
    const [whole, lower, comma, max] = match;
    upper = comma === undefined ? Number(lower) : max === undefined || max === '' ? Number.POSITIVE_INFINITY : Number(max);
    length = whole.length;
  } else {
    return undefined;
  }
  // A lazy quantifier (`*?`) backtracks the same way.
  if (pattern.charAt(i + length) === '?') length += 1;
  return { upper, length };
}

/** The length of the escape starting at `i` (a backslash), or a refusal for a backreference. */
function escapeAt(pattern: string, i: number): { length: number } | { backreference: string } {
  const next = pattern.charAt(i + 1);
  if (/[1-9]/.test(next)) return { backreference: `\\${/^\d+/.exec(pattern.slice(i + 1))?.[0] ?? next}` };
  if (next === 'k' && pattern.charAt(i + 2) === '<') {
    const end = pattern.indexOf('>', i);
    return { backreference: pattern.slice(i, end === -1 ? pattern.length : end + 1) };
  }
  if ((next === 'p' || next === 'P' || next === 'u') && pattern.charAt(i + 2) === '{') {
    const end = pattern.indexOf('}', i);
    return { length: end === -1 ? pattern.length - i : end - i + 1 };
  }
  if (next === 'u') return { length: 6 };
  if (next === 'x') return { length: 4 };
  if (next === 'c') return { length: 3 };
  return { length: 2 };
}

/** The length of the character class starting at `i` (`[`). */
function classAt(pattern: string, i: number): number {
  let j = i + 1;
  if (pattern.charAt(j) === '^') j += 1;
  // A `]` first in the class would be a syntax error with `u`, so the first `]` ends it.
  while (j < pattern.length && pattern.charAt(j) !== ']') j += pattern.charAt(j) === '\\' ? 2 : 1;
  return j - i + 1;
}

/** The length of a group opener at `i` (`(`, `(?:`, `(?=`, `(?!`, `(?<=`, `(?<!`, `(?<name>`). */
function groupOpenerAt(pattern: string, i: number): number {
  if (pattern.charAt(i + 1) !== '?') return 1;
  const kind = pattern.charAt(i + 2);
  if (kind === ':' || kind === '=' || kind === '!') return 3;
  if (kind === '<') {
    const after = pattern.charAt(i + 3);
    if (after === '=' || after === '!') return 4;
    const end = pattern.indexOf('>', i);
    return end === -1 ? pattern.length - i : end - i + 1;
  }
  return 2;
}

/** The ReDoS heuristic of contract §3.3 item 2, on a pattern that compiles. */
function unsafeReason(pattern: string): string | undefined {
  const stack: Frame[] = [{ repeats: false, alternates: false }];
  const top = (): Frame => stack[stack.length - 1] ?? { repeats: false, alternates: false };
  /** The group just closed, when the last atom is a group. */
  let lastGroup: Frame | undefined;
  let i = 0;
  while (i < pattern.length) {
    const c = pattern.charAt(i);
    const quantifier = quantifierAt(pattern, i);
    if (quantifier && i > 0) {
      if (quantifier.upper > 1) {
        if (lastGroup?.repeats) return `a repeated group contains another repetition (${pattern.slice(0, i + quantifier.length)})`;
        if (lastGroup?.alternates) return `a repeated group contains an alternation (${pattern.slice(0, i + quantifier.length)})`;
        top().repeats = true;
      }
      lastGroup = undefined;
      i += quantifier.length;
      continue;
    }
    lastGroup = undefined;
    if (c === '\\') {
      const escape = escapeAt(pattern, i);
      if ('backreference' in escape) return `backreferences are not allowed (${escape.backreference})`;
      i += escape.length;
    } else if (c === '[') {
      i += classAt(pattern, i);
    } else if (c === '(') {
      stack.push({ repeats: false, alternates: false });
      i += groupOpenerAt(pattern, i);
    } else if (c === ')') {
      const closed = stack.pop() ?? { repeats: false, alternates: false };
      const parent = top();
      parent.repeats ||= closed.repeats;
      parent.alternates ||= closed.alternates;
      lastGroup = closed;
      i += 1;
    } else {
      if (c === '|') top().alternates = true;
      i += 1;
    }
  }
  return undefined;
}

/** Checks one pattern (contract §3.3). */
export function checkPattern(pattern: string): PatternCheck {
  if (pattern.length > MAX_PATTERN_LENGTH) {
    return { ok: false, code: 'PATTERN_INVALID', reason: `a pattern has at most ${String(MAX_PATTERN_LENGTH)} characters` };
  }
  try {
    new RegExp(pattern, 'u');
  } catch (error: unknown) {
    return {
      ok: false,
      code: 'PATTERN_INVALID',
      reason: `it is not a valid regular expression: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  const reason = unsafeReason(pattern);
  return reason === undefined ? { ok: true } : { ok: false, code: 'PATTERN_UNSAFE', reason };
}
