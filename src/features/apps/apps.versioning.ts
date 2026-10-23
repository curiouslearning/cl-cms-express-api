// Schema version numbers (spec 017, contract §3.4; research R10, R17): semantic-version precedence, and the version
// suggestion with the breaking and additive changes between the latest version's definition and a new one.
import {
  childPointer,
  definitionPointer,
  problem,
  SEMVER_PATTERN,
  type Definition,
  type DefinitionNode,
  type Field,
  type Problem,
  type UnionOption,
} from './apps.definition';

export type Bump = 'initial' | 'none' | 'patch' | 'minor' | 'major';

/** One change between two definitions (contract §3.4). */
export interface Change {
  code: string;
  /** Instance path template ("" = the root). */
  path: string;
  /** JSON Pointer into the new definition; absent for removals. */
  at?: string;
  message: string;
}

export interface VersionSuggestion {
  /** The latest version's schemaVersion; null when the app has none. */
  latest: string | null;
  bump: Bump;
  suggested: string;
  /** `bump` is `major` exactly when this is not empty. */
  breakingChanges: Change[];
  additiveChanges: Change[];
}

// Precedence (semver 2.0.0 §11) ----------------------------------------------------------------------------------------

interface Parsed {
  major: number;
  minor: number;
  patch: number;
  pre: string[];
}

const parse = (version: string): Parsed | undefined => {
  const match = SEMVER_PATTERN.exec(version);
  if (!match) return undefined;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    pre: match[4] === undefined ? [] : match[4].slice(1).split('.'),
  };
};

const NUMERIC = /^\d+$/;

const compareIdentifiers = (a: string, b: string): number => {
  const an = NUMERIC.test(a);
  const bn = NUMERIC.test(b);
  if (an && bn) return Math.sign(Number(a) - Number(b));
  // Numeric identifiers have lower precedence than alphanumeric ones.
  if (an !== bn) return an ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
};

/** Negative when `a` precedes `b`, 0 when equal, positive when `a` is greater. Both must be semantic versions. */
export function compareVersions(a: string, b: string): number {
  const x = parse(a);
  const y = parse(b);
  if (!x || !y) throw new Error(`Not a semantic version: ${!x ? a : b}`);
  const core = Math.sign(x.major - y.major) || Math.sign(x.minor - y.minor) || Math.sign(x.patch - y.patch);
  if (core !== 0) return core;
  // A version without a pre-release is greater than one with.
  if (x.pre.length === 0 || y.pre.length === 0) return Math.sign(y.pre.length - x.pre.length);
  for (let i = 0; i < Math.min(x.pre.length, y.pre.length); i += 1) {
    const order = compareIdentifiers(x.pre[i] ?? '', y.pre[i] ?? '');
    if (order !== 0) return order;
  }
  return Math.sign(x.pre.length - y.pre.length);
}

/** The bump a chosen version makes over the latest one: `major` if MAJOR grew, `minor` if only MINOR grew, else `patch`. */
export function bumpOf(latest: string, chosen: string): 'major' | 'minor' | 'patch' {
  const x = parse(latest);
  const y = parse(chosen);
  if (!x || !y) throw new Error(`Not a semantic version: ${!x ? latest : chosen}`);
  if (y.major > x.major) return 'major';
  if (y.major === x.major && y.minor > x.minor) return 'minor';
  return 'patch';
}

const RANK: Record<Bump, number> = { initial: 0, none: 0, patch: 1, minor: 2, major: 3 };

/**
 * `SCHEMA_VERSION_UNDERSTATES_CHANGE` (contract §3.4 rule 4): the chosen version is greater than the latest but bumps
 * less than the suggestion. Undefined otherwise (also when a version is not a semantic version).
 */
export function understatesChange(suggestion: VersionSuggestion, chosen: string): Problem | undefined {
  const { latest, bump } = suggestion;
  if (latest === null || parse(latest) === undefined || parse(chosen) === undefined) return undefined;
  if (compareVersions(chosen, latest) <= 0) return undefined;
  const made = bumpOf(latest, chosen);
  if (RANK[made] >= RANK[bump]) return undefined;
  return problem(
    'SCHEMA_VERSION_UNDERSTATES_CHANGE',
    'warning',
    `${chosen} is a ${made} bump over ${latest}, but the changes suggest a ${bump} bump (${suggestion.suggested})`,
  );
}

// Comparison ---------------------------------------------------------------------------------------------------------

const BREAKING = new Set([
  'FIELD_REMOVED',
  'FIELD_NOW_REQUIRED',
  'REQUIRED_FIELD_ADDED',
  'TYPE_CHANGED',
  'MAP_CLOSED',
  'CONSTRAINT_TIGHTENED',
  'PATTERN_CHANGED',
  'ENUM_VALUE_REMOVED',
  'UNION_OPTION_REMOVED',
  'REFERENCE_KIND_REMOVED',
  'RAW_CHANGED',
]);

/** Most node pairs a comparison visits (definitions expanded where used, as for depth). */
export const COMPARISON_LIMIT = 100_000;

/** Canonical JSON: keys sorted, so key order never makes two definitions differ. */
export const canonicalJson = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) =>
    typeof v === 'object' && v !== null && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );

/** A definition without its version string, canonically. */
const bodyOf = ({ schemaVersion: _version, ...rest }: Definition): string => canonicalJson(rest);

const show = (value: unknown): string => JSON.stringify(value);

interface Side {
  definition: Definition;
  node: DefinitionNode;
  at: string;
  /** Definitions entered on the way here (cycles stop the comparison). */
  stack: readonly string[];
}

type Bound = 'min' | 'max';

class Comparison {
  readonly changes: Change[] = [];
  /** Removed fields, each with its position in the old definition's pre-order (field indexes from the root). */
  private readonly removed: { order: readonly number[]; change: Change }[] = [];
  private visits = 0;
  exhausted = false;

  constructor(private readonly limit: number) {}

  private add(code: string, path: string, at: string | undefined, message: string): void {
    const change: Change = { code, path, message };
    if (at !== undefined) change.at = at;
    this.changes.push(change);
  }

  /** Removals in pre-order of the old definition. */
  removals(): Change[] {
    const before = (a: readonly number[], b: readonly number[]): number => {
      for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
        const d = (a[i] ?? 0) - (b[i] ?? 0);
        if (d !== 0) return d;
      }
      return a.length - b.length;
    };
    return [...this.removed].sort((x, y) => before(x.order, y.order)).map((r) => r.change);
  }

  /** Follows refs; undefined for an unknown definition or a cycle. */
  private deref(side: Side): Side | undefined {
    let current = side;
    while (current.node.type === 'ref') {
      const name = current.node.definition;
      const target = current.definition.definitions[name];
      if (target === undefined || current.stack.includes(name)) return undefined;
      current = { ...current, node: target, at: definitionPointer(name), stack: [...current.stack, name] };
    }
    return current;
  }

  private bound(kind: Bound, what: string, before: number | undefined, after: number | undefined, path: string, at: string): void {
    if (before === after) return;
    const tightened =
      after !== undefined && (before === undefined || (kind === 'min' ? after > before : after < before));
    const description =
      before === undefined
        ? `${what} ${String(after)} added`
        : after === undefined
          ? `${what} ${String(before)} removed`
          : `${what} changed from ${String(before)} to ${String(after)}`;
    this.add(tightened ? 'CONSTRAINT_TIGHTENED' : 'CONSTRAINT_LOOSENED', path, at, description);
  }

  private pattern(before: string | undefined, after: string | undefined, path: string, at: string): void {
    if (before === after) return;
    if (after === undefined) this.add('CONSTRAINT_LOOSENED', path, at, `pattern ${show(before)} removed`);
    else this.add('PATTERN_CHANGED', path, at, before === undefined ? `pattern ${show(after)} added` : `pattern changed from ${show(before)} to ${show(after)}`);
  }

  private constraints(before: Record<string, unknown>, after: Record<string, unknown>, path: string, at: string): void {
    const num = (record: Record<string, unknown>, key: string): number | undefined => {
      const value = record[key];
      return typeof value === 'number' ? value : undefined;
    };
    const text = (record: Record<string, unknown>, key: string): string | undefined => {
      const value = record[key];
      return typeof value === 'string' ? value : undefined;
    };
    this.bound('min', 'minLength', num(before, 'minLength'), num(after, 'minLength'), path, at);
    this.bound('max', 'maxLength', num(before, 'maxLength'), num(after, 'maxLength'), path, at);
    this.bound('min', 'minimum', num(before, 'minimum'), num(after, 'minimum'), path, at);
    this.bound('max', 'maximum', num(before, 'maximum'), num(after, 'maximum'), path, at);
    this.bound('min', 'minItems', num(before, 'minItems'), num(after, 'minItems'), path, at);
    this.bound('max', 'maxItems', num(before, 'maxItems'), num(after, 'maxItems'), path, at);
    this.pattern(text(before, 'pattern'), text(after, 'pattern'), path, at);
  }

  /** Whether a union option of the primitive's type is not tighter than the primitive (a widening). */
  private static widensTo(primitive: DefinitionNode, option: UnionOption | undefined): boolean {
    if (!option) return false;
    const before = primitive as Record<string, unknown>;
    const after = option as Record<string, unknown>;
    for (const key of ['minLength', 'minimum'] as const) {
      const a = after[key];
      const b = before[key];
      if (typeof a === 'number' && (typeof b !== 'number' || a > b)) return false;
    }
    for (const key of ['maxLength', 'maximum'] as const) {
      const a = after[key];
      const b = before[key];
      if (typeof a === 'number' && (typeof b !== 'number' || a < b)) return false;
    }
    return after['pattern'] === undefined || after['pattern'] === before['pattern'];
  }

  private fields(before: readonly Field[], after: readonly Field[], oldSide: Side, newSide: Side, path: string, order: readonly number[]): void {
    const old = new Map(before.map((f, i) => [f.key, { field: f, index: i }]));
    after.forEach((f, i) => {
      const fieldAt = `${newSide.at}/fields/${String(i)}/node`;
      const fieldPath = childPointer(path, f.key);
      const found = old.get(f.key);
      if (!found) {
        this.add(f.required ? 'REQUIRED_FIELD_ADDED' : 'OPTIONAL_FIELD_ADDED', fieldPath, fieldAt, `field "${f.key}" added${f.required ? ' as required' : ''}`);
        return;
      }
      const previous = found.field;
      if (!previous.required && f.required) this.add('FIELD_NOW_REQUIRED', fieldPath, fieldAt, `field "${f.key}" is now required`);
      if (previous.required && !f.required) this.add('FIELD_NOW_OPTIONAL', fieldPath, fieldAt, `field "${f.key}" is now optional`);
      this.nodes({ ...oldSide, node: previous.node, at: '' }, { ...newSide, node: f.node, at: fieldAt }, fieldPath, [...order, found.index]);
    });
    const kept = new Set(after.map((f) => f.key));
    before.forEach((f, i) => {
      if (!kept.has(f.key)) {
        this.removed.push({ order: [...order, i], change: { code: 'FIELD_REMOVED', path: childPointer(path, f.key), message: `field "${f.key}" removed` } });
      }
    });
  }

  nodes(oldInput: Side, newInput: Side, path: string, order: readonly number[]): void {
    if (this.exhausted) return;
    this.visits += 1;
    if (this.visits > this.limit) {
      this.exhausted = true;
      return;
    }
    const oldSide = this.deref(oldInput);
    const newSide = this.deref(newInput);
    // A cycle or an unknown definition (only in definitions that do not pass their checks) is not compared further.
    if (!oldSide || !newSide) return;
    const before = oldSide.node;
    const after = newSide.node;
    const at = newSide.at;

    if (before.type === 'raw' && after.type === 'raw') {
      if (canonicalJson(before.schema) !== canonicalJson(after.schema)) this.add('RAW_CHANGED', path, at, 'the as-is fragment changed');
      return;
    }
    if (before.type === 'raw' || after.type === 'raw') {
      this.add('RAW_CHANGED', path, at, `${before.type} became ${after.type}`);
      return;
    }

    if (before.type !== after.type) {
      this.typeChange(oldSide, newSide, path, order);
      return;
    }

    switch (after.type) {
      case 'string':
      case 'integer':
      case 'number':
        this.constraints(before, after, path, at);
        return;
      case 'enum': {
        const was = (before as typeof after).values;
        const keys = new Set(after.values.map((v) => show(v)));
        const old = new Set(was.map((v) => show(v)));
        for (const v of was) if (!keys.has(show(v))) this.add('ENUM_VALUE_REMOVED', path, at, `enum value ${show(v)} removed`);
        for (const v of after.values) if (!old.has(show(v))) this.add('ENUM_VALUE_ADDED', path, at, `enum value ${show(v)} added`);
        return;
      }
      case 'union': {
        const was = (before as typeof after).options;
        for (const option of was) {
          if (!after.options.some((o) => o.type === option.type)) this.add('UNION_OPTION_REMOVED', path, at, `union option ${option.type} removed`);
        }
        after.options.forEach((option, i) => {
          const previous = was.find((o) => o.type === option.type);
          if (!previous) this.add('UNION_OPTION_ADDED', path, at, `union option ${option.type} added`);
          else this.constraints(previous, option, path, `${at}/options/${String(i)}`);
        });
        return;
      }
      case 'reference': {
        const was = (before as typeof after).to;
        for (const kind of was) if (!after.to.includes(kind)) this.add('REFERENCE_KIND_REMOVED', path, at, `reference kind ${kind} removed`);
        for (const kind of after.to) if (!was.includes(kind)) this.add('REFERENCE_KIND_ADDED', path, at, `reference kind ${kind} added`);
        return;
      }
      case 'array': {
        const old = before as typeof after;
        this.constraints(old, after, path, at);
        this.nodes({ ...oldSide, node: old.items }, { ...newSide, node: after.items, at: `${at}/items` }, childPointer(path, '[]'), [...order, 0]);
        return;
      }
      case 'object':
        this.fields((before as typeof after).fields, after.fields, oldSide, newSide, path, order);
        return;
      case 'map': {
        const old = before as typeof after;
        this.fields(old.fields, after.fields, oldSide, newSide, path, order);
        this.nodes(
          { ...oldSide, node: old.values },
          { ...newSide, node: after.values, at: `${at}/values` },
          childPointer(path, '{}'),
          [...order, old.fields.length],
        );
        return;
      }
      default:
        // boolean: no constraint.
        return;
    }
  }

  private typeChange(oldSide: Side, newSide: Side, path: string, order: readonly number[]): void {
    const before = oldSide.node;
    const after = newSide.node;
    const at = newSide.at;
    const changed = `type changed from ${before.type} to ${after.type}`;
    if (before.type === 'integer' && after.type === 'number') {
      this.add('TYPE_WIDENED', path, at, 'integer widened to number');
      this.constraints(before, after, path, at);
      return;
    }
    if (
      (before.type === 'string' || before.type === 'integer' || before.type === 'number' || before.type === 'boolean') &&
      after.type === 'union'
    ) {
      const option = after.options.find((o) => o.type === before.type);
      if (Comparison.widensTo(before, option)) this.add('TYPE_WIDENED', path, at, `${before.type} widened to a union`);
      else this.add('TYPE_CHANGED', path, at, `${changed} without an equally loose ${before.type} option`);
      return;
    }
    if (before.type === 'enum' && after.type === 'string') {
      const loose = after.minLength === undefined && after.maxLength === undefined && after.pattern === undefined;
      if (loose && before.values.every((v) => typeof v === 'string')) this.add('TYPE_WIDENED', path, at, 'enum of strings widened to string');
      else this.add('TYPE_CHANGED', path, at, changed);
      return;
    }
    if (before.type === 'object' && after.type === 'map') {
      this.add('TYPE_WIDENED', path, at, 'object widened to map (other keys are now allowed)');
      this.fields(before.fields, after.fields, oldSide, newSide, path, order);
      return;
    }
    if (before.type === 'map' && after.type === 'object') {
      this.add('MAP_CLOSED', path, at, 'map closed to object (other keys are no longer allowed)');
      this.fields(before.fields, after.fields, oldSide, newSide, path, order);
      return;
    }
    this.add('TYPE_CHANGED', path, at, changed);
  }
}

const nextVersion = (latest: string, bump: 'patch' | 'minor' | 'major'): string => {
  const v = parse(latest);
  if (!v) return '1.0.0';
  if (bump === 'major') return `${String(v.major + 1)}.0.0`;
  if (bump === 'minor') return `${String(v.major)}.${String(v.minor + 1)}.0`;
  return `${String(v.major)}.${String(v.minor)}.${String(v.patch + 1)}`;
};

/** The version suggestion for `next` against the app's latest version (contract §3.4). */
export function suggestVersion(latest: Definition | null, next: Definition, limit = COMPARISON_LIMIT): VersionSuggestion {
  if (latest === null) return { latest: null, bump: 'initial', suggested: '1.0.0', breakingChanges: [], additiveChanges: [] };
  const comparison = new Comparison(limit);
  comparison.nodes(
    { definition: latest, node: latest.root, at: '/root', stack: [] },
    { definition: next, node: next.root, at: '/root', stack: [] },
    '',
    [],
  );
  const all = comparison.exhausted
    ? [{ code: 'TYPE_CHANGED', path: '', at: '/root', message: `the definitions are too large to compare field by field (over ${String(limit)} nodes expanded): treated as breaking` }]
    : [...comparison.changes, ...comparison.removals()];
  const breakingChanges = all.filter((c) => BREAKING.has(c.code));
  const additiveChanges = all.filter((c) => !BREAKING.has(c.code));
  const bump: Bump =
    breakingChanges.length > 0 ? 'major' : additiveChanges.length > 0 ? 'minor' : bodyOf(latest) !== bodyOf(next) ? 'patch' : 'none';
  const suggested = bump === 'none' ? latest.schemaVersion : nextVersion(latest.schemaVersion, bump);
  return { latest: latest.schemaVersion, bump, suggested, breakingChanges, additiveChanges };
}
