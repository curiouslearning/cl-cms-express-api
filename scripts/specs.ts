// Entry for `npm run specs:stamp` and `npm run specs:check` (Git Issue #137), run from the repository root.
//   stamp [--dry-run] [--all] [--date YYYY-MM-DD] (today in UTC by default): the agent, in a branch's last commit after merging `develop`;
//     only the branch's own fragments (its name starts with the issue) unless --all.
//   check [--base <git ref>] [--require-stamped]: CI's `gates` job, against the pull request's base branch;
//     --require-stamped (a pull request into `main`) refuses any fragment left and always checks the counts.
// The work is in spec-docs.ts; this repository's settings in spec-docs.config.ts.
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { SpecDocsError, check, fileSystem, stamp, type RepoReader } from './spec-docs';
import { GIT_MISSING, specDocsConfig } from './spec-docs.config';

const USAGE =
  'usage: npm run specs:stamp -- [--dry-run] [--all] [--date YYYY-MM-DD] | npm run specs:check -- [--base <git ref>] [--require-stamped]';

interface Options {
  command: 'stamp' | 'check';
  dryRun: boolean;
  all: boolean;
  requireStamped: boolean;
  date?: string;
  base?: string;
}

function parse(args: readonly string[]): Options | undefined {
  const [command, ...rest] = args;
  if (command !== 'stamp' && command !== 'check') return undefined;
  const options: Options = { command, dryRun: false, all: false, requireStamped: false };
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    const value = rest[i + 1];
    if (command === 'stamp' && arg === '--dry-run') options.dryRun = true;
    else if (command === 'stamp' && arg === '--all') options.all = true;
    else if (command === 'check' && arg === '--require-stamped') options.requireStamped = true;
    else if (command === 'stamp' && arg === '--date' && value !== undefined) {
      options.date = value;
      i += 1;
    } else if (command === 'check' && arg === '--base' && value !== undefined) {
      options.base = value;
      i += 1;
    } else return undefined;
  }
  return options;
}

/** Today in UTC, so the stamp date does not depend on the machine's time zone. */
const today = (): string => new Date().toISOString().slice(0, 10);

const git = (root: string, args: readonly string[]): { status: number | null; stdout: string } => {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  if ((result.error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') throw new SpecDocsError([GIT_MISSING]);
  if (result.error) throw result.error;
  return { status: result.status, stdout: result.stdout };
};

/** The base branch's files, read with `git show <ref>:<file>`. */
function gitReader(root: string, ref: string): RepoReader {
  if (git(root, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).status !== 0) {
    throw new SpecDocsError([`unknown base "${ref}" (fetch it first)`]);
  }
  return {
    read: (file) => {
      const shown = git(root, ['show', `${ref}:${file}`]);
      return shown.status === 0 ? shown.stdout : undefined;
    },
    list: () => [],
    tracked: () => [],
  };
}

/** The repository on disk, counting only the files git tracks, so a stray untracked file changes no count. */
function trackedRepository(root: string): RepoReader {
  return {
    ...fileSystem(root),
    tracked: (dir) => {
      const listed = git(root, ['ls-files', '-z', '--', dir]);
      if (listed.status !== 0) {
        throw new SpecDocsError(['not in a git repository: the counts are taken from the files git tracks']);
      }
      return listed.stdout
        .split('\0')
        .filter((file) => file !== '' && existsSync(path.join(root, file)))
        .sort();
    },
  };
}

/** The issue of the branch checked out, from its name `<issue>-<short-name>`. */
function branchIssue(root: string): number {
  const head = git(root, ['rev-parse', '--abbrev-ref', 'HEAD']);
  const name = head.status === 0 ? head.stdout.trim() : '';
  const match = /^(\d+)-/.exec(name);
  if (!match) {
    throw new SpecDocsError([
      head.status === 0
        ? `cannot tell this branch's issue from its name "${name}" (<issue>-<short-name>); pass --all to stamp every fragment`
        : "cannot tell this branch's issue (not in a git repository); pass --all to stamp every fragment",
    ]);
  }
  return Number(match[1]);
}

function run(args: readonly string[], root: string): number {
  const options = parse(args);
  if (!options) {
    console.error(USAGE);
    return 1;
  }
  const repo = trackedRepository(root);
  try {
    if (options.command === 'check') {
      const problems = check(repo, specDocsConfig, {
        ...(options.base === undefined ? {} : { base: gitReader(root, options.base) }),
        requireStamped: options.requireStamped,
      });
      if (problems.length > 0) throw new SpecDocsError(problems);
      console.log('spec documents: ok');
      return 0;
    }
    const result = stamp(repo, specDocsConfig, options.date ?? today(), options.all ? {} : { issue: branchIssue(root) });
    const verb = options.dryRun ? 'would ' : '';
    for (const [file, text] of result.writes) {
      if (!options.dryRun) writeFileSync(path.join(root, file), text);
      console.log(`${verb}${options.dryRun ? 'write' : 'wrote'} ${file}`);
    }
    for (const file of result.removes) {
      if (!options.dryRun) rmSync(path.join(root, file));
      console.log(`${verb}${options.dryRun ? 'remove' : 'removed'} ${file}`);
    }
    if (result.writes.size === 0 && result.removes.length === 0) console.log('spec documents: nothing to stamp');
    return 0;
  } catch (error: unknown) {
    if (!(error instanceof SpecDocsError)) throw error;
    for (const problem of error.problems) console.error(problem);
    return 1;
  }
}

process.exitCode = run(process.argv.slice(2), process.cwd());
