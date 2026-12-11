/**
 * Exit codes of `node dist/db.js` (spec 016, contracts/rollback-cli.md; 8 from spec 084). Codes 2–8 are decided before anything
 * changes; 1 means the work failed and its transaction rolled back. A deploy script tells "switch images, the schema is
 * fine" from "a human must decide" by these.
 */
export const DB_EXIT = {
  done: 0,
  /** Database unreachable, a statement failed, anything unexpected. */
  failed: 1,
  /** Bad or missing arguments, an unknown command or tag, a target that is not applied. */
  usage: 2,
  /** A guarded table or column holds data and `--allow-data-loss` was not given. */
  dataLoss: 3,
  /** An irreversible migration (or one without a down file) is in the way. */
  irreversible: 4,
  /** `--deployment` missing or not the database's marker, or given for an unmarked database. */
  deployment: 5,
  /** The database has a migration this image does not know (a newer image applied it). */
  unknownMigration: 6,
  /** The schema is not at this image's head (a migration is pending), so the command cannot run yet. */
  notAtHead: 7,
  /** `copy-load` (spec 084): a moved table on the target holds rows, or a target file differs from the bundle's. */
  notEmpty: 8,
} as const;

export type DbExitCode = (typeof DB_EXIT)[keyof typeof DB_EXIT];

/** A db command's expected failure: its message is the one-line reason, `exitCode` what the process exits with. */
export class DbCommandError extends Error {
  override readonly name = 'DbCommandError';

  /**
   * @param message the one-line reason (stderr)
   * @param details more for the operator, such as an irreversible migration's manual steps (stdout, may span lines)
   */
  constructor(
    message: string,
    readonly exitCode: Exclude<DbExitCode, 0>,
    readonly details?: string,
  ) {
    super(message);
  }
}

/** The process exit code for an error a db command threw: its own code, or 1. */
export const exitCodeOf = (error: unknown): Exclude<DbExitCode, 0> =>
  error instanceof DbCommandError ? error.exitCode : DB_EXIT.failed;

/** How the one-line message is labelled: `usage` (2), `refused` (3–6), `failed` (1). */
export function outcomeOf(error: unknown): 'usage' | 'refused' | 'failed' {
  const code = exitCodeOf(error);
  if (code === DB_EXIT.usage) return 'usage';
  return code === DB_EXIT.failed ? 'failed' : 'refused';
}
