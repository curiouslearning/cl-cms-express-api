// Alias-free on purpose, like migrate.ts: test support can import it without Jest's moduleNameMapper.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

/**
 * Down migrations (spec 016). Drizzle has none: each journal entry `drizzle/<tag>.sql` is paired with a hand-written
 * `drizzle/down/<tag>.sql` that returns the schema to the previous migration's. Statements are separated by Drizzle's
 * `--> statement-breakpoint`; whole-line comments carry the directives:
 *
 * - `-- guard: table <t>` / `-- guard: column <t>.<c>`: the down destroys that table's rows or that column's values, so a
 *   rollback refuses when they hold data, unless `--allow-data-loss`. A column guard may name the column's default,
 *   `-- guard: column <t>.<c> default '<literal>'`: the column then holds data only where it is not null and differs from
 *   that literal (an untouched column does not block the rollback);
 * - `-- irreversible: <reason>`: no automatic down; every following comment line is a manual step, and there is no SQL.
 *
 * The format and the rules `checkMigrations` enforces: specs/016-migration-rollback/data-model.md.
 */

/** Down files, relative to the migrations folder. */
export const DOWN_FOLDER = 'down';
export const STATEMENT_BREAKPOINT = '--> statement-breakpoint';

export interface JournalEntry {
  idx: number;
  tag: string;
  /** Drizzle's `when`: the `created_at` of the migration's row in `drizzle.__drizzle_migrations`. */
  when: number;
}

export type DownGuard =
  | { kind: 'table'; table: string }
  | { kind: 'column'; table: string; column: string; /** The column's default: a value equal to it is not data. */ default?: string };

export interface ReversibleDown {
  tag: string;
  kind: 'reversible';
  /** SQL statements in file order (comments kept; Postgres ignores them). */
  statements: string[];
  guards: DownGuard[];
}

export interface IrreversibleDown {
  tag: string;
  kind: 'irreversible';
  reason: string;
  manualSteps: string[];
}

export type DownMigration = ReversibleDown | IrreversibleDown;

const journalSchema = z.object({
  entries: z.array(z.object({ idx: z.number().int(), tag: z.string().min(1), when: z.number().int() })),
});

/** The journal entries of a migrations folder, in order. */
export function readJournal(folder: string): JournalEntry[] {
  const file = path.resolve(folder, 'meta/_journal.json');
  return journalSchema.parse(JSON.parse(readFileSync(file, 'utf8'))).entries.map(({ idx, tag, when }) => ({ idx, tag, when }));
}

export const downFileOf = (folder: string, tag: string): string => path.resolve(folder, DOWN_FOLDER, `${tag}.sql`);

/** `drizzle/down/<tag>.sql` as the messages name it. */
const downName = (tag: string): string => `drizzle/${DOWN_FOLDER}/${tag}.sql`;

const IDENT = '[a-z_][a-z0-9_]*';
/** A quoted identifier in a guard: `"my table"` (a doubled `""` is a quote). */
const QUOTED = '"(?:[^"]|"")+"';
const GUARD_NAME = `${IDENT}|${QUOTED}`;
/** A single-quoted literal (a doubled `''` is a quote). */
const LITERAL = "'((?:[^']|'')*)'";
const GUARD = new RegExp(`^(?:table (${GUARD_NAME})|column (${GUARD_NAME})\\.(${GUARD_NAME})(?: default ${LITERAL})?)$`);
const DIRECTIVE = /^--\s*([a-z][a-z-]*)\s*:(.*)$/i;

/** A guard's name as Postgres stores it: quoted as written, bare as is (bare guard names are lower case). */
const guardName = (name: string): string => (name.startsWith('"') ? name.slice(1, -1).replace(/""/g, '"') : name);

/** A name as a guard or message writes it: bare when it can be, quoted otherwise. */
export const displayName = (name: string): string => (new RegExp(`^${IDENT}$`).test(name) ? name : `"${name.replace(/"/g, '""')}"`);

interface Sanitized {
  /** The SQL with comments removed, string literals emptied and quoted identifiers replaced by `__q<n>__`. */
  code: string;
  /** The quoted identifiers, by placeholder number, unquoted. */
  quoted: string[];
}

/**
 * Prepares SQL for keyword matching: `--` and (nested) `/* … *\/` comments become a space, so `DROP /* c *\/ TABLE`
 * reads `DROP TABLE` and a "cascade" in a comment is not seen; '…', E'…' and $tag$…$tag$ literals become `''`, so text
 * in a string is not a statement; "quoted identifiers" become placeholders, so a name with spaces or keywords stays one
 * token and keeps its case.
 */
function sanitize(text: string): Sanitized {
  let out = '';
  const quoted: string[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text.charAt(i);
    const next = text.charAt(i + 1);
    if (c === '-' && next === '-') {
      const end = text.indexOf('\n', i);
      i = end === -1 ? text.length : end;
      out += ' ';
    } else if (c === '/' && next === '*') {
      let depth = 1;
      i += 2;
      while (i < text.length && depth > 0) {
        if (text.startsWith('/*', i)) {
          depth += 1;
          i += 2;
        } else if (text.startsWith('*/', i)) {
          depth -= 1;
          i += 2;
        } else i += 1;
      }
      out += ' ';
    } else if (c === "'") {
      // E'…' takes backslash escapes; '…' only doubled quotes.
      const escapes = /[eE]$/.test(out) && !/[\w$][eE]$/.test(out);
      i += 1;
      while (i < text.length) {
        if (escapes && text.charAt(i) === '\\') i += 2;
        else if (text.charAt(i) === "'" && text.charAt(i + 1) === "'") i += 2;
        else if (text.charAt(i) === "'") {
          i += 1;
          break;
        } else i += 1;
      }
      out += "''";
    } else if (c === '$' && /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/.test(text.slice(i)) && !/[\w$]$/.test(out)) {
      const opener = /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/.exec(text.slice(i))?.[0] ?? '$$';
      const end = text.indexOf(opener, i + opener.length);
      i = end === -1 ? text.length : end + opener.length;
      out += "''";
    } else if (c === '"') {
      let name = '';
      i += 1;
      while (i < text.length) {
        if (text.charAt(i) === '"' && text.charAt(i + 1) === '"') {
          name += '"';
          i += 2;
        } else if (text.charAt(i) === '"') {
          i += 1;
          break;
        } else {
          name += text.charAt(i);
          i += 1;
        }
      }
      quoted.push(name);
      out += `__q${String(quoted.length - 1)}__`;
    } else {
      out += c;
      i += 1;
    }
  }
  return { code: out, quoted };
}

/** The SQL of a chunk without comments; empty for a chunk of comments only. */
const codeOf = (chunk: string): string => sanitize(chunk).code.trim();

export interface ParsedDown {
  down?: DownMigration;
  problems: string[];
}

/** Parses a down file's text; problems are prefixed with the tag. */
export function parseDown(tag: string, text: string): ParsedDown {
  const problems: string[] = [];
  const guards: DownGuard[] = [];
  let irreversible: { reason: string; steps: string[] } | undefined;
  const chunks = text.replace(/\r\n/g, '\n').split(STATEMENT_BREAKPOINT);
  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('--') || trimmed.startsWith(STATEMENT_BREAKPOINT)) continue;
    const match = DIRECTIVE.exec(trimmed);
    const name = match?.[1]?.toLowerCase();
    const value = (match?.[2] ?? '').trim();
    if (name === 'guard') {
      const guard = GUARD.exec(value);
      if (!guard) problems.push(`${tag}: malformed guard "${value}" (expected "table <t>" or "column <t>.<c>", optionally "default '<literal>'" after a column)`);
      else if (guard[1]) guards.push({ kind: 'table', table: guardName(guard[1]) });
      else {
        const column = { kind: 'column' as const, table: guardName(guard[2] ?? ''), column: guardName(guard[3] ?? '') };
        guards.push(guard[4] === undefined ? column : { ...column, default: guard[4].replace(/''/g, "'") });
      }
    } else if (name === 'irreversible') {
      if (irreversible) problems.push(`${tag}: more than one irreversible directive`);
      if (value === '') problems.push(`${tag}: the irreversible directive needs a reason`);
      irreversible = { reason: value, steps: [] };
    } else if (name !== undefined) {
      problems.push(`${tag}: unknown directive "${name}" (only "guard" and "irreversible")`);
    } else if (irreversible) {
      const step = trimmed.replace(/^--\s?/, '').trim();
      if (step !== '') irreversible.steps.push(step);
    }
  }
  const statements = chunks.filter((chunk) => codeOf(chunk) !== '').map((chunk) => chunk.trim());

  if (irreversible) {
    if (statements.length > 0) problems.push(`${tag}: an irreversible down must not hold SQL statements`);
    if (irreversible.steps.length === 0) problems.push(`${tag}: an irreversible down needs manual steps (comment lines after it)`);
    if (guards.length > 0) problems.push(`${tag}: an irreversible down takes no guards`);
    if (problems.length > 0) return { problems };
    return { down: { tag, kind: 'irreversible', reason: irreversible.reason, manualSteps: irreversible.steps }, problems };
  }
  if (statements.length === 0) problems.push(`${tag}: no statement (write the down SQL, or an irreversible note)`);
  problems.push(...unguardedDestruction(tag, statements, guards));
  if (problems.length > 0) return { problems };
  return { down: { tag, kind: 'reversible', statements, guards }, problems };
}

/** An identifier after sanitizing: a placeholder for a quoted one, or a bare word. */
const WORD = '(?:__q\\d+__|[A-Za-z_][\\w$]*)';
const NAME = `${WORD}(?:\\.${WORD})?`;
const NAME_LIST = `${NAME}(?:\\s*,\\s*${NAME})*`;
/** Keywords after DROP in ALTER TABLE that do not drop a column (only when bare: "default" quoted is a column). */
const NOT_A_COLUMN = new Set(['constraint', 'default', 'not', 'identity', 'expression']);

interface Resolved {
  name: string;
  quoted: boolean;
}

/**
 * What a reversible down destroys without a guard naming it: DROP TABLE / VIEW / MATERIALIZED VIEW, TRUNCATE, DELETE
 * FROM (table guards); DROP COLUMN, ALTER COLUMN … TYPE, UPDATE … SET (column guards, or a guard on the table). DROP
 * SCHEMA and CASCADE are never allowed: they drop objects no guard names. Matched on sanitized SQL (no comments, no
 * string contents), so neither hides nor invents a statement.
 */
function unguardedDestruction(tag: string, statements: string[], guards: DownGuard[]): string[] {
  const problems: string[] = [];
  const tableGuarded = (table: string): boolean => guards.some((g) => g.kind === 'table' && g.table === table);
  const columnGuarded = (table: string, column: string): boolean =>
    tableGuarded(table) || guards.some((g) => g.kind === 'column' && g.table === table && g.column === column);
  const add = (problem: string): void => {
    if (!problems.includes(problem)) problems.push(problem);
  };
  const needTable = (what: string, table: string): void => {
    if (!tableGuarded(table)) add(`${tag}: ${what} ${displayName(table)} needs "-- guard: table ${displayName(table)}"`);
  };
  const needColumn = (what: string, table: string, column: string): void => {
    const shown = `${displayName(table)}.${displayName(column)}`;
    if (!columnGuarded(table, column)) add(`${tag}: ${what} ${shown} needs "-- guard: column ${shown}"`);
  };

  for (const statement of statements) {
    const { code: clean, quoted } = sanitize(statement);
    /** `__q0__` → its quoted name; a bare word → lower case (Postgres folds it); a schema prefix is dropped. */
    const resolve = (name: string): Resolved => {
      const last = name.split('.').pop()?.trim() ?? '';
      const placeholder = /^__q(\d+)__$/.exec(last);
      return placeholder ? { name: quoted[Number(placeholder[1])] ?? '', quoted: true } : { name: last.toLowerCase(), quoted: false };
    };
    const names = (list: string): string[] => list.split(',').map((name) => resolve(name).name);
    // A chunk may hold several statements: check each on its own, so one ALTER TABLE's actions stay with its table.
    for (const part of clean.split(';')) {
      const code = part.replace(/\s+/g, ' ').trim();
      if (code === '') continue;
      if (/\bcascade\b/i.test(code)) add(`${tag}: CASCADE is not allowed in a down (name every object it drops)`);
      if (/\bDROP SCHEMA\b/i.test(code)) add(`${tag}: DROP SCHEMA is not allowed in a down (drop each object, with its guard)`);
      for (const m of code.matchAll(new RegExp(`\\bDROP (TABLE|VIEW|MATERIALIZED VIEW) (?:IF EXISTS )?(${NAME_LIST})`, 'gi'))) {
        for (const table of names(m[2] ?? '')) needTable(`DROP ${(m[1] ?? '').toUpperCase()}`, table);
      }
      for (const m of code.matchAll(new RegExp(`\\bTRUNCATE (?:TABLE )?(?:ONLY )?(${NAME_LIST})`, 'gi'))) {
        for (const table of names(m[1] ?? '')) needTable('TRUNCATE', table);
      }
      for (const m of code.matchAll(new RegExp(`\\bDELETE FROM (?:ONLY )?(${NAME})`, 'gi'))) {
        needTable('DELETE FROM', resolve(m[1] ?? '').name);
      }
      for (const m of code.matchAll(new RegExp(`\\bUPDATE (?:ONLY )?(${NAME})\\b.*?\\bSET\\b(.*)`, 'gi'))) {
        const table = resolve(m[1] ?? '').name;
        const assignments = (m[2] ?? '').split(/\b(?:WHERE|FROM|RETURNING)\b/i)[0] ?? '';
        const columns = [...assignments.matchAll(new RegExp(`(?:^|,)\\s*(${WORD})\\s*=`, 'g'))].map((a) => resolve(a[1] ?? '').name);
        if (columns.length === 0) needTable('UPDATE', table);
        for (const column of columns) needColumn('UPDATE … SET', table, column);
      }
      for (const m of code.matchAll(new RegExp(`\\bALTER TABLE (?:IF EXISTS )?(?:ONLY )?(${NAME}) (.*)`, 'gi'))) {
        const table = resolve(m[1] ?? '').name;
        const actions = m[2] ?? '';
        for (const d of actions.matchAll(new RegExp(`\\bDROP (?:COLUMN )?(?:IF EXISTS )?(${WORD})`, 'gi'))) {
          const column = resolve(d[1] ?? '');
          if (!column.quoted && NOT_A_COLUMN.has(column.name)) continue;
          needColumn('DROP COLUMN', table, column.name);
        }
        for (const t of actions.matchAll(new RegExp(`\\bALTER (?:COLUMN )?(${WORD}) (?:SET DATA )?TYPE\\b`, 'gi'))) {
          needColumn('ALTER COLUMN … TYPE', table, resolve(t[1] ?? '').name);
        }
      }
    }
  }
  return problems;
}

/** The parsed down of `tag`, or undefined when there is no down file. Throws on a malformed one. */
export function readDown(folder: string, tag: string): DownMigration | undefined {
  const file = downFileOf(folder, tag);
  if (!existsSync(file)) return undefined;
  const { down, problems } = parseDown(tag, readFileSync(file, 'utf8'));
  if (!down) throw new Error(`${downName(tag)} is malformed: ${problems.join('; ')}`);
  return down;
}

const snapshotSchema = z.object({ id: z.string().min(1), prevId: z.string().min(1) });

/**
 * What breaks the order of a journal (Git Issue #61 review): `idx` counts from 0 without a gap; `when` only grows,
 * because Drizzle applies a migration only when its `when` is later than the last one a database has, so an earlier one
 * merged later would be skipped in silence; each `meta/<number>_snapshot.json` follows the one before it. Two branches
 * that each generated a migration break this when the second one merges: it is generated again on top of the first.
 */
function orderProblems(folder: string, entries: readonly JournalEntry[]): string[] {
  const problems: string[] = [];
  let previous: { tag: string; when: number; snapshotId: string | undefined } | undefined;
  entries.forEach(({ idx, tag, when }, position) => {
    if (idx !== position) problems.push(`${tag}: journal idx ${String(idx)}, expected ${String(position)}`);
    else if (Number(tag.split('_')[0]) !== idx) problems.push(`${tag}: its number is not its journal idx ${String(idx)}: generate it again`);
    if (previous !== undefined && when <= previous.when) {
      problems.push(`${tag}: its "when" is not later than ${previous.tag}'s, so a database at ${previous.tag} would skip it: generate it again`);
    }
    const name = `${tag.split('_')[0] ?? ''}_snapshot.json`;
    const file = path.resolve(folder, 'meta', name);
    const snapshot = existsSync(file) ? snapshotSchema.parse(JSON.parse(readFileSync(file, 'utf8'))) : undefined;
    if (snapshot === undefined) problems.push(`${tag}: no snapshot (drizzle/meta/${name})`);
    else if (previous?.snapshotId !== undefined && snapshot.prevId !== previous.snapshotId) {
      problems.push(`${tag}: its snapshot does not follow ${previous.tag}'s: generate it again`);
    }
    previous = { tag, when, snapshotId: snapshot?.id };
  });
  return problems;
}

/**
 * Every problem with a migrations folder (empty when all is well): the journal's order, a journal tag without a down, a
 * down without a journal tag, and each down's format problems. `npm test` runs it on `drizzle/` (spec 016 FR-009).
 */
export function checkMigrations(folder: string): string[] {
  const entries = readJournal(folder);
  const tags = entries.map((entry) => entry.tag);
  const dir = path.resolve(folder, DOWN_FOLDER);
  const files = existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith('.sql')) : [];
  const problems = orderProblems(folder, entries);
  for (const tag of tags) {
    const file = downFileOf(folder, tag);
    if (!existsSync(file)) {
      problems.push(`${tag}: no down file (${downName(tag)}): write its down SQL, or an irreversible note with manual steps`);
      continue;
    }
    problems.push(...parseDown(tag, readFileSync(file, 'utf8')).problems);
  }
  for (const file of files) {
    const tag = file.slice(0, -'.sql'.length);
    if (!tags.includes(tag)) problems.push(`${tag}: down file without a migration in the journal (${downName(tag)})`);
  }
  return problems;
}
