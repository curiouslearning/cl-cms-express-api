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
 *   rollback refuses when they hold data, unless `--allow-data-loss`;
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

export type DownGuard = { kind: 'table'; table: string } | { kind: 'column'; table: string; column: string };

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
const GUARD = new RegExp(`^(?:table (${IDENT})|column (${IDENT})\\.(${IDENT}))$`);
const DIRECTIVE = /^--\s*([a-z][a-z-]*)\s*:(.*)$/i;

const isComment = (line: string): boolean => line.trimStart().startsWith('--');

/** The SQL of a chunk without its comment lines; empty for a chunk of comments only. */
const codeOf = (chunk: string): string =>
  chunk
    .split('\n')
    .filter((line) => !isComment(line))
    .join('\n')
    .trim();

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
      if (!guard) problems.push(`${tag}: malformed guard "${value}" (expected "table <t>" or "column <t>.<c>")`);
      else if (guard[1]) guards.push({ kind: 'table', table: guard[1] });
      else guards.push({ kind: 'column', table: guard[2] ?? '', column: guard[3] ?? '' });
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

/** `"engines"`, `public.engines`, `"public"."engines"` → `engines`. */
const bareName = (name: string): string => (name.split('.').pop() ?? '').replace(/"/g, '').trim().toLowerCase();
const NAME = '(?:"[^"]+"|[\\w]+)(?:\\.(?:"[^"]+"|[\\w]+))?';
const NAME_LIST = `${NAME}(?:\\s*,\\s*${NAME})*`;
const names = (list: string): string[] => list.split(',').map(bareName);
/** Keywords after DROP in ALTER TABLE that do not drop a column. */
const NOT_A_COLUMN = new Set(['constraint', 'default', 'not', 'identity', 'expression']);

/** What a reversible down destroys without a guard naming it, plus CASCADE (it would drop objects no guard names). */
function unguardedDestruction(tag: string, statements: string[], guards: DownGuard[]): string[] {
  const problems: string[] = [];
  const tableGuarded = (table: string): boolean => guards.some((g) => g.kind === 'table' && g.table === table);
  const columnGuarded = (table: string, column: string): boolean =>
    tableGuarded(table) || guards.some((g) => g.kind === 'column' && g.table === table && g.column === column);
  const needTable = (what: string, table: string): void => {
    if (!tableGuarded(table)) problems.push(`${tag}: ${what} ${table} needs "-- guard: table ${table}"`);
  };
  // A chunk may hold several statements: check each on its own, so one ALTER TABLE's actions stay with its table.
  const parts = statements.flatMap((statement) => codeOf(statement).split(';'));
  for (const part of parts) {
    const code = part.replace(/\s+/g, ' ');
    if (/\bcascade\b/i.test(code)) problems.push(`${tag}: CASCADE is not allowed in a down (name every object it drops)`);
    for (const m of code.matchAll(new RegExp(`\\bDROP TABLE (?:IF EXISTS )?(${NAME_LIST})`, 'gi'))) {
      for (const table of names(m[1] ?? '')) needTable('DROP TABLE', table);
    }
    for (const m of code.matchAll(new RegExp(`\\bTRUNCATE (?:TABLE )?(?:ONLY )?(${NAME_LIST})`, 'gi'))) {
      for (const table of names(m[1] ?? '')) needTable('TRUNCATE', table);
    }
    for (const m of code.matchAll(new RegExp(`\\bDELETE FROM (?:ONLY )?(${NAME})`, 'gi'))) {
      needTable('DELETE FROM', bareName(m[1] ?? ''));
    }
    for (const m of code.matchAll(new RegExp(`\\bALTER TABLE (?:IF EXISTS )?(?:ONLY )?(${NAME}) (.*)`, 'gi'))) {
      const table = bareName(m[1] ?? '');
      for (const d of (m[2] ?? '').matchAll(new RegExp(`\\bDROP (?:COLUMN )?(?:IF EXISTS )?(${NAME})`, 'gi'))) {
        const column = bareName(d[1] ?? '');
        if (NOT_A_COLUMN.has(column)) continue;
        if (!columnGuarded(table, column)) {
          problems.push(`${tag}: DROP COLUMN ${table}.${column} needs "-- guard: column ${table}.${column}"`);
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

/**
 * Every problem with a migrations folder's downs (empty when all is well): a journal tag without a down, a down without
 * a journal tag, and each down's format problems. `npm test` runs it on `drizzle/` (spec 016 FR-009).
 */
export function checkMigrations(folder: string): string[] {
  const tags = readJournal(folder).map((entry) => entry.tag);
  const dir = path.resolve(folder, DOWN_FOLDER);
  const files = existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith('.sql')) : [];
  const problems: string[] = [];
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
