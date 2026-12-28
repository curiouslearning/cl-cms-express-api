import { parseArgs } from 'node:util';
import { eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { createPostgresRegistryWriter, sentenceFacts, sentencesTable, syllableFacts, syllablesTable, type SentenceRecord, type SyllableRecord } from '@/features/library';
import { languagesTable, lockLanguageForShare } from '@/features/languages';
import {
  graphemeFacts,
  graphemesTable,
  graphemeSoundsTable,
  phonemeFacts,
  phonemesTable,
  wordFacts,
  wordSegmentsTable,
  wordsTable,
  type GraphemeRecord,
  type PhonemeRecord,
  type SoundRecord,
  type WordRecord,
  type WordSegmentRecord,
} from '@/features/phonics';
import type { GameAssetType, DbTx, RegistryEntry, SoundAudio } from '@/shared/data/asset-registry';
import type { Database } from './client';
import { DB_EXIT, DbCommandError } from './exit-codes';

/**
 * `db register-library` (spec 019 T025): the one-off catch-up for a deployed database whose phonics rows were written
 * before migrations 0015 to 0020 and so have no `library_assets` row. It registers them through the SAME registry
 * writer the app uses (same keys, same facts and fingerprints, computed from the stored row), one transaction per
 * language. It never updates, retires or deletes a registry row and never touches apps, contents or files.
 */

export const REGISTER_LIBRARY_USAGE = 'usage: db register-library [--dry-run] [--language <code>] [--deployment <name>]';

const flagsSchema = z.object({
  language: z.string().min(1, '--language takes a language code').optional(),
  deployment: z.string().min(1, '--deployment takes the deployment name').optional(),
  'dry-run': z.boolean().optional(),
});

export interface RegisterLibraryFlags {
  language?: string;
  deployment?: string;
  dryRun: boolean;
}

/** Parses the flags; anything wrong is a usage error (2). */
export function parseRegisterLibraryArgs(args: readonly string[]): RegisterLibraryFlags {
  let values: unknown;
  try {
    values = parseArgs({
      args: [...args],
      strict: true,
      allowPositionals: false,
      options: { language: { type: 'string' }, deployment: { type: 'string' }, 'dry-run': { type: 'boolean' } },
    }).values;
  } catch (error: unknown) {
    throw new DbCommandError(`${error instanceof Error ? error.message : String(error)}; ${REGISTER_LIBRARY_USAGE}`, DB_EXIT.usage);
  }
  const parsed = flagsSchema.safeParse(values);
  if (!parsed.success) {
    throw new DbCommandError(`${parsed.error.issues.map((issue) => issue.message).join('; ')}; ${REGISTER_LIBRARY_USAGE}`, DB_EXIT.usage);
  }
  const flags = parsed.data;
  return {
    ...(flags.language !== undefined ? { language: flags.language } : {}),
    ...(flags.deployment !== undefined ? { deployment: flags.deployment } : {}),
    dryRun: flags['dry-run'] === true,
  };
}

/** The asset tables, in the order they are registered and reported. UI text is always registered as it is written. */
const TYPES: readonly { type: GameAssetType; table: string }[] = [
  { type: 'grapheme', table: 'graphemes' },
  { type: 'phoneme', table: 'phonemes' },
  { type: 'word', table: 'words' },
  { type: 'syllable', table: 'syllables' },
  { type: 'sentence', table: 'sentences' },
];

type Executor = Pick<Database, 'execute'>;

/** Asset ids of a language and type that have no live registry row, oldest first (a stable key order). */
async function missingIds(db: Executor, { type, table }: (typeof TYPES)[number], language: string): Promise<string[]> {
  const result = await db.execute<{ id: string }>(sql`
    select t.id from ${sql.identifier(table)} t
    where t.language_code = ${language}
      and not exists (select 1 from library_assets a where a.id = t.id and a.asset_type = ${type} and a.language_code = t.language_code and a.retired_at is null)
    order by t.created_at, t.id`);
  return result.rows.map((row) => row.id);
}

async function totalOf(db: Executor, table: string, language: string): Promise<number> {
  const result = await db.execute<{ n: number }>(sql`select count(*)::int as n from ${sql.identifier(table)} where language_code = ${language}`);
  return result.rows[0]?.n ?? 0;
}

/** Every language that owns at least one asset row. */
async function languagesWithAssets(db: Executor): Promise<string[]> {
  const parts = TYPES.map(({ table }) => sql`select language_code from ${sql.identifier(table)}`);
  const result = await db.execute<{ language_code: string }>(sql`select distinct language_code from (${sql.join(parts, sql` union all `)}) u order by 1`);
  return result.rows.map((row) => row.language_code);
}

const MAX_IDS_SHOWN = 10;

/** What one language reports: per type, how many rows were (or would be) registered and how many already had a row. */
export interface LanguageReport {
  language: string;
  types: { type: GameAssetType; registered: number; already: number }[];
}

/**
 * The registry entries for one type, from the rows as stored (facts exactly as the app computes them).
 * Known limit: `inArray` binds one parameter per id. A language's rows per type are far below Postgres' 65535-parameter
 * limit (tens to thousands), so the ids are not chunked.
 */
async function entriesOf(tx: DbTx, spec: (typeof TYPES)[number], ids: string[]): Promise<RegistryEntry[]> {
  if (ids.length === 0) return [];
  const entry = (row: { id: string; languageCode: string; createdAt: Date }, facts: { text: string; contentFingerprint: string; audioFingerprint: string | null; soundAudio?: SoundAudio[] }): RegistryEntry =>
    ({ id: row.id, languageCode: row.languageCode, type: spec.type, ...facts, at: row.createdAt });
  const order = <T extends { createdAt: Date; id: string }>(rows: T[]): T[] =>
    rows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  switch (spec.type) {
    case 'grapheme': {
      const rows = order((await tx.select().from(graphemesTable).where(inArray(graphemesTable.id, ids))) as unknown as GraphemeRecord[]);
      const sounds = (await tx.select().from(graphemeSoundsTable).where(inArray(graphemeSoundsTable.graphemeId, ids))) as unknown as SoundRecord[];
      return rows.map((row) => entry(row, graphemeFacts(row, sounds.filter((sound) => sound.graphemeId === row.id))));
    }
    case 'phoneme': {
      const rows = order((await tx.select().from(phonemesTable).where(inArray(phonemesTable.id, ids))) as unknown as PhonemeRecord[]);
      return rows.map((row) => entry(row, phonemeFacts(row)));
    }
    case 'word': {
      const rows = order((await tx.select().from(wordsTable).where(inArray(wordsTable.id, ids))) as unknown as WordRecord[]);
      const segments = (await tx.select().from(wordSegmentsTable).where(inArray(wordSegmentsTable.wordId, ids))) as unknown as WordSegmentRecord[];
      return rows.map((row) =>
        entry(row, wordFacts(row, segments.filter((s) => s.wordId === row.id).sort((a, b) => a.position - b.position).map((s) => s.soundId))),
      );
    }
    case 'syllable': {
      const rows = order((await tx.select().from(syllablesTable).where(inArray(syllablesTable.id, ids))) as unknown as SyllableRecord[]);
      return rows.map((row) => entry(row, syllableFacts(row)));
    }
    case 'sentence': {
      const rows = order((await tx.select().from(sentencesTable).where(inArray(sentencesTable.id, ids))) as unknown as SentenceRecord[]);
      return rows.map((row) => entry(row, sentenceFacts(row)));
    }
  }
}

/**
 * Registers one language's missing rows in one transaction (or, for a dry run, only counts them). Ends by re-checking
 * that nothing of the language is still missing: if it is, the transaction rolls back and the language stays untouched.
 */
export async function registerLanguage(db: Database, language: string, dryRun: boolean): Promise<LanguageReport> {
  if (dryRun) {
    const types: LanguageReport['types'] = [];
    for (const spec of TYPES) {
      const missing = (await missingIds(db, spec, language)).length;
      types.push({ type: spec.type, registered: missing, already: (await totalOf(db, spec.table, language)) - missing });
    }
    return { language, types };
  }
  const registry = createPostgresRegistryWriter();
  return db.transaction(async (tx) => {
    await lockLanguageForShare(tx, language);
    const types: LanguageReport['types'] = [];
    for (const spec of TYPES) {
      const entries = await entriesOf(tx, spec, await missingIds(tx, spec, language));
      for (const entry of entries) await registry.register(tx, entry);
      const left = await missingIds(tx, spec, language);
      if (left.length > 0) {
        const shown = left.slice(0, MAX_IDS_SHOWN).join(', ');
        const more = left.length > MAX_IDS_SHOWN ? `, and ${String(left.length - MAX_IDS_SHOWN)} more` : '';
        throw new Error(`${language} ${spec.type}: ${String(left.length)} row(s) still have no live registry row after registering (ids: ${shown}${more}); a retired registry row with the same id keeps it from being registered`);
      }
      types.push({ type: spec.type, registered: entries.length, already: (await totalOf(tx, spec.table, language)) - entries.length });
    }
    return { language, types };
  });
}

/**
 * The invariant "every live asset has exactly one live registry row" (ids are unique), per type; returns the violations.
 * Every read happens in one REPEATABLE READ READ ONLY transaction, so the answer is one consistent snapshot.
 */
export async function libraryInvariantViolations(db: Database, language?: string): Promise<string[]> {
  return db.transaction(
    async (tx) => {
      const languages = language !== undefined ? [language] : await languagesWithAssets(tx);
      const problems: string[] = [];
      for (const code of languages) {
        for (const spec of TYPES) {
          const missing = (await missingIds(tx, spec, code)).length;
          if (missing > 0) problems.push(`${code} ${spec.type}: ${String(missing)} without a live registry row`);
        }
      }
      return problems;
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );
}

/** `en grapheme: 26 registered, 0 already` (a dry run says `would register`). */
export function formatLanguageReport(report: LanguageReport, dryRun: boolean): string[] {
  return report.types.map(
    ({ type, registered, already }) => `${report.language} ${type}: ${String(registered)} ${dryRun ? 'would be registered' : 'registered'}, ${String(already)} already`,
  );
}

export interface RegisterLibraryDeps {
  /** Throws a DbCommandError unless the schema is at this image's head (the command wires migrationStatus). */
  assertAtHead: (db: Database) => Promise<void>;
  /** The deployment marker (null when unmarked) and the `--deployment` check (the command wires confirmDeployment). */
  confirm: (db: Database, given: string | undefined) => Promise<void>;
  /** One safe line for a failure (the command wires describeDatabaseError): no SQL or parameters. */
  describeError: (error: unknown) => string;
}

/** The innermost error of a cause chain: drizzle wraps the driver error in a query error whose message carries the SQL and its parameters. */
function rootCause(error: unknown): unknown {
  let current = error;
  for (let depth = 0; depth < 5 && typeof current === 'object' && current !== null && 'cause' in current && current.cause != null; depth += 1) {
    current = current.cause;
  }
  return current;
}

/** Runs the command: the lines it prints, or a DbCommandError (the lines in its details). */
export async function runRegisterLibrary(db: Database, args: readonly string[], { assertAtHead, confirm, describeError }: RegisterLibraryDeps): Promise<string> {
  const flags = parseRegisterLibraryArgs(args);
  await confirm(db, flags.deployment);
  await assertAtHead(db);
  if (flags.language !== undefined) {
    const known = await db.select({ code: languagesTable.code }).from(languagesTable).where(eq(languagesTable.code, flags.language));
    if (known.length === 0) throw new DbCommandError(`--language ${flags.language} is not a language of this database; ${REGISTER_LIBRARY_USAGE}`, DB_EXIT.usage);
  }
  const languages = flags.language !== undefined ? [flags.language] : await languagesWithAssets(db);
  const lines: string[] = flags.dryRun ? ['dry run: nothing is written'] : [];
  let registered = 0;
  for (const language of languages) {
    let report: LanguageReport;
    try {
      report = await registerLanguage(db, language, flags.dryRun);
    } catch (error: unknown) {
      throw new DbCommandError(
        `${language} was left untouched: ${describeError(rootCause(error))}`,
        DB_EXIT.failed,
        lines.length > 0 ? lines.join('\n') : undefined,
      );
    }
    registered += report.types.reduce((sum, item) => sum + item.registered, 0);
    lines.push(...formatLanguageReport(report, flags.dryRun));
  }
  if (!flags.dryRun) {
    let problems: string[];
    try {
      problems = await libraryInvariantViolations(db, flags.language);
    } catch (error: unknown) {
      throw new DbCommandError(`the invariant check failed: ${describeError(rootCause(error))}`, DB_EXIT.failed, lines.join('\n'));
    }
    if (problems.length > 0) {
      throw new DbCommandError(
        `the invariant "every live asset has exactly one live registry row" does not hold: ${problems.join('; ')}; rerun the command (an older API image may have written rows meanwhile)`,
        DB_EXIT.failed,
        lines.join('\n'),
      );
    }
    lines.push('invariant OK: every live asset has exactly one live registry row');
  }
  lines.push(`${flags.dryRun ? 'would register' : 'registered'} ${String(registered)} row(s) in ${String(languages.length)} language(s)`);
  return lines.join('\n');
}
