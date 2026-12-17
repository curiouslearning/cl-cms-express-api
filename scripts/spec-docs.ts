// The spec documents' numbers, set at merge by script (Git Issue #137). A branch writes its change-log lines as
// fragments (`docs/specs/changes/<issue>-<document>.md`) and picks no version; `npm run specs:stamp`, run by the agent
// in the branch's last commit, gives each document that has fragments its next version, joins the fragments into its
// change log, rewrites the trace targets and the TESTSPEC's counts, and removes the fragments. `npm run specs:check`
// (CI's `gates` job) checks the fragments, the counts and hand edits. The repository's own settings are in
// `spec-docs.config.ts`: this file is copied to another repository unchanged. The entry is `specs.ts`.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

/** Reads the repository: paths are relative to its root, with `/` separators. */
export interface RepoReader {
  /** The file's text, or undefined when there is no such file. */
  read(file: string): string | undefined;
  /** Every file under `dir`, recursively (`node_modules` and dot folders left out); empty when there is no `dir`. */
  list(dir: string): string[];
  /** The files under `dir` that are counted: those git tracks (the entry), or every file (a plain folder). */
  tracked(dir: string): string[];
}

/** One row of the counts table: its first cell is `label`, its value is written by `value`. */
export interface CountRow {
  label: string;
  value(repo: RepoReader): string;
}

/** The tables of one document that give each test file's count in a row `| \`<file>\` | N (k outlines) | … |`. */
export interface ScenarioTables {
  document: string;
  /** A row's first cell is a test file when it ends with this (`.feature`). */
  fileSuffix: string;
  /** Every test file, each in exactly one row (by its path, or its base name when that is unique). */
  files(repo: RepoReader): string[];
  /** A test file's count and, of it, the outlines. */
  count(text: string): { all: number; outlines: number };
}

/** A section of a document whose entries are fragments `<issue>-<document>-<section>.md`, put at its top, dated. */
export interface SectionFragments {
  document: string;
  section: string;
}

export interface SpecDocsConfig {
  /** Folder of the documents, each `<NAME>.md`. */
  specsDir: string;
  /** The documents, by name (`PRD`, `DEVSPEC`, …); a fragment names one in lower case. */
  documents: readonly string[];
  /** Folder of the change-log fragments. */
  fragmentsDir: string;
  /** The document holding the counts table. */
  countsDocument: string;
  countRows: readonly CountRow[];
  scenarioTables?: ScenarioTables;
  sectionFragments?: readonly SectionFragments[];
}

export interface FragmentLine {
  author: string;
  sentence: string;
}

export interface Fragment {
  file: string;
  issue: number;
  document: string;
  /** Change-log lines; empty for a section fragment. */
  lines: FragmentLine[];
  /** A section fragment's section and paragraph (`**<title>.**<text>`). */
  section?: { name: string; title: string; text: string };
}

/** What a stamp would change: the new text of each file it rewrites, and the fragments it removes. */
export interface StampResult {
  writes: Map<string, string>;
  removes: string[];
}

/** A refusal, with one line per problem. */
export class SpecDocsError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(problems.join('\n'));
    this.name = 'SpecDocsError';
  }
}

const FRAGMENT_NAME = /^(\d+)-([a-z]+)(?:-(\d+))?\.md$/;
const SECTION_ENTRY = /^\*\*(\S.*?)\.\*\*(\s+\S[\s\S]*)$/;
const DATED_TITLE = /\d{4}-\d{2}-\d{2}$/;
const FRAGMENT_LINE = /^- (\S.*?) — (\S.*\.)$/;
const DATED_LINE = /^- \d{4}-\d{2}-\d{2} — /;
const STATUS_LINE = /^\*\*Status:\*\* v(\d+)\.(\d+) \((.*)\) · \*\*Last updated:\*\* (\d{4}-\d{2}-\d{2})$/m;
const STATUS_ANY = /^\*\*Status:\*\* .*$/m;
const TRACE_LINE = /^\*\*Trace targets:\*\* .*$/m;
const CHANGE_LOG_HEADING = /^## \d+\. Change log\s*$/m;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A reader over a folder on disk; every file counts as tracked. */
export function fileSystem(root: string): RepoReader {
  const walk = (dir: string): string[] =>
    readdirSync(path.join(root, dir)).flatMap((name) => {
      if (name === 'node_modules' || name.startsWith('.')) return [];
      const file = `${dir}/${name}`;
      return statSync(path.join(root, file)).isDirectory() ? walk(file) : [file];
    });
  const list = (dir: string): string[] => (existsSync(path.join(root, dir)) ? walk(dir) : []);
  return {
    read: (file) => (existsSync(path.join(root, file)) ? readFileSync(path.join(root, file), 'utf8') : undefined),
    list,
    tracked: list,
  };
}

export const documentPath = (config: SpecDocsConfig, name: string): string => `${config.specsDir}/${name}.md`;

const crlf = (file: string): string =>
  `${file}: CRLF line endings; save the file with LF line endings (your editor's line-ending setting, or dos2unix ${file})`;

/** The fragments in the folder, in issue order, and the problems with any of them. */
export function readFragments(repo: RepoReader, config: SpecDocsConfig): { fragments: Fragment[]; problems: string[] } {
  const fragments: Fragment[] = [];
  const problems: string[] = [];
  const known = config.documents.map((name) => name.toLowerCase());
  const sections = (config.sectionFragments ?? []).map((entry) => `${entry.document.toLowerCase()}-${entry.section}`);
  for (const file of repo.list(config.fragmentsDir).sort()) {
    const name = file.slice(config.fragmentsDir.length + 1);
    if (name === 'README.md') continue;
    const match = FRAGMENT_NAME.exec(name);
    if (!match) {
      problems.push(
        `${file}: a fragment is named <issue>-<document>.md (${known.join(', ')}) or <issue>-<document>-<section>.md (${sections.join(', ')})`,
      );
      continue;
    }
    const [, issue = '', document = '', section] = match;
    if (!known.includes(document)) {
      problems.push(`${file}: unknown document "${document}" (${known.join(', ')})`);
      continue;
    }
    const text = repo.read(file) ?? '';
    if (text.includes('\r')) {
      problems.push(crlf(file));
      continue;
    }
    if (section !== undefined) {
      if (!sections.includes(`${document}-${section}`)) {
        problems.push(`${file}: no section fragments for "${document}-${section}" (${sections.join(', ')})`);
        continue;
      }
      const entry = SECTION_ENTRY.exec(text.trim());
      if (!entry) problems.push(`${file}: expected a paragraph "**<title>.** <text>" (no date: the stamp adds it)`);
      else if (DATED_TITLE.test(entry[1] ?? '')) problems.push(`${file}: no date in a fragment; the stamp adds it`);
      else {
        fragments.push({
          file,
          issue: Number(issue),
          document: document.toUpperCase(),
          lines: [],
          section: { name: section, title: entry[1] ?? '', text: entry[2] ?? '' },
        });
      }
      continue;
    }
    const lines: FragmentLine[] = [];
    text.split('\n').forEach((raw, i) => {
      const line = raw.trimEnd();
      if (line === '') return;
      const at = `${file}:${String(i + 1)}`;
      if (DATED_LINE.test(line)) problems.push(`${at}: no date in a fragment; the stamp adds it`);
      else {
        const parts = FRAGMENT_LINE.exec(line);
        if (parts) lines.push({ author: parts[1] ?? '', sentence: parts[2] ?? '' });
        else if (line.endsWith('?')) {
          problems.push(`${at}: the sentence ends with "?"; end it with a full stop (write the question as a statement)`);
        } else problems.push(`${at}: expected "- <author> — <one sentence>." (an em dash, ending with a full stop)`);
      }
    });
    if (lines.length === 0 && !problems.some((problem) => problem.startsWith(`${file}:`))) {
      problems.push(`${file}: no change-log line`);
    }
    fragments.push({ file, issue: Number(issue), document: document.toUpperCase(), lines });
  }
  for (const fragment of fragments.filter((candidate) => candidate.section !== undefined)) {
    const own = `${config.fragmentsDir}/${String(fragment.issue)}-${fragment.document.toLowerCase()}.md`;
    if (!fragments.some((candidate) => candidate.file === own)) {
      problems.push(`${fragment.file}: needs a change-log line in ${own}`);
    }
  }
  fragments.sort((a, b) => a.issue - b.issue || a.file.localeCompare(b.file));
  return { fragments, problems };
}

/** The `vX.Y` of a document's Status line, or undefined when the line is not of the expected form. */
export function statusVersion(text: string): string | undefined {
  const match = STATUS_LINE.exec(text);
  return match ? `v${match[1] ?? ''}.${match[2] ?? ''}` : undefined;
}

/** The next version: the minor number plus one (`v0.9` → `v0.10`). */
export function nextVersion(version: string): string {
  const [major = '0', minor = '0'] = version.slice(1).split('.');
  return `v${major}.${String(Number(minor) + 1)}`;
}

/** The change-log section: from its heading to the next `## ` heading or the end. */
function changeLogBounds(text: string): { start: number; end: number } | undefined {
  const heading = CHANGE_LOG_HEADING.exec(text);
  if (!heading) return undefined;
  const after = heading.index + heading[0].length;
  const next = /^## /m.exec(text.slice(after));
  return { start: heading.index, end: next ? after + next.index : text.length };
}

export function changeLog(text: string): string | undefined {
  const bounds = changeLogBounds(text);
  return bounds ? text.slice(bounds.start, bounds.end) : undefined;
}

/** Appends lines after the last non-blank line of the change-log section. */
function appendToChangeLog(text: string, lines: readonly string[]): string {
  const bounds = changeLogBounds(text) as { start: number; end: number };
  const section = text.slice(bounds.start, bounds.end);
  const body = section.trimEnd();
  return `${text.slice(0, bounds.start)}${body}\n${lines.join('\n')}${section.slice(body.length)}${text.slice(bounds.end)}`;
}

const ROW = (label: string): RegExp => new RegExp(`^\\| ${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\| (.*) \\|$`, 'm');

/** The value written in each count row (undefined when the row is missing). */
export function writtenCounts(text: string, config: SpecDocsConfig): Map<string, string | undefined> {
  return new Map(config.countRows.map((row) => [row.label, ROW(row.label).exec(text)?.[1]]));
}

/** The value of each count row, counted from the repository. */
export function countedValues(repo: RepoReader, config: SpecDocsConfig): Map<string, string> {
  return new Map(config.countRows.map((row) => [row.label, row.value(repo)]));
}

const TABLE_ROW = /^\| `([^`]+)` \| ([^|]*?) \|(.*)$/;
const TABLE_CELL = /^\d+(?: \(\d+ outlines?\))?$/;
const COUNT_HEADING = /^(## (\d+)\. .*· )(\d+) (scenarios?)\b(.*)$/;
const scenarios = (count: number): string => `${String(count)} scenario${count === 1 ? '' : 's'}`;

const countCell = (all: number, outlines: number): string =>
  outlines === 0 ? String(all) : `${String(all)} (${String(outlines)} outline${outlines === 1 ? '' : 's'})`;

/**
 * The document's section tables with each test file's count, and each `· N scenarios` heading the sum of its rows,
 * written from the code; `problems` are what the stamp cannot write (a file with no row, a row naming no file),
 * `differences` the counts written otherwise than counted. Undefined when the configuration has no tables.
 */
export function scenarioTables(
  repo: RepoReader,
  config: SpecDocsConfig,
  text: string,
): { text: string; problems: string[]; differences: string[] } | undefined {
  const tables = config.scenarioTables;
  if (!tables) return undefined;
  const doc = documentPath(config, tables.document);
  const files = tables.files(repo);
  const byName = new Map<string, string[]>();
  for (const file of files) {
    for (const name of new Set([file, path.posix.basename(file)])) byName.set(name, [...(byName.get(name) ?? []), file]);
  }
  const problems: string[] = [];
  const differences: string[] = [];
  const rows = new Map<string, number>();
  const lines = text.split('\n');
  let section = '';
  let heading = -1;
  let sum = 0;
  const closeSection = (): void => {
    const parts = COUNT_HEADING.exec(lines[heading] ?? '');
    if (!parts) return;
    const [, start = '', , number = '', word = '', end = ''] = parts;
    const written = `${number} ${word}`;
    if (written !== scenarios(sum)) {
      differences.push(`${doc}: section ${section} heading: written "· ${written}", counted "· ${scenarios(sum)}"`);
    }
    lines[heading] = `${start}${scenarios(sum)}${end}`;
  };
  lines.forEach((line, i) => {
    if (line.startsWith('## ')) {
      closeSection();
      section = /^## (\d+)\./.exec(line)?.[1] ?? '';
      heading = i;
      sum = 0;
      return;
    }
    const row = TABLE_ROW.exec(line);
    if (!row?.[1]?.endsWith(tables.fileSuffix)) return;
    const [, name = '', cell = '', rest = ''] = row;
    const found = byName.get(name) ?? [];
    const at = `${doc}: section ${section}, \`${name}\``;
    if (found.length !== 1) {
      problems.push(`${at}: ${found.length === 0 ? 'no such feature file' : 'names several files; write its path'}`);
      return;
    }
    const file = found[0] ?? '';
    rows.set(file, (rows.get(file) ?? 0) + 1);
    if (!TABLE_CELL.test(cell.trim())) {
      problems.push(`${at}: the count "${cell.trim()}" is not "N" or "N (k outlines)"`);
      return;
    }
    const { all, outlines } = tables.count(repo.read(file) ?? '');
    const counted = countCell(all, outlines);
    sum += all;
    if (cell.trim() !== counted) differences.push(`${at}: written "${cell.trim()}", counted "${counted}"`);
    lines[i] = `| \`${name}\` | ${counted} |${rest}`;
  });
  closeSection();
  for (const file of files) {
    const count = rows.get(file) ?? 0;
    if (count === 0) {
      problems.push(`${file}: no row in a ${tables.document} section table (add one; the stamp writes its count)`);
    } else if (count > 1) {
      problems.push(`${file}: ${String(count)} rows in the ${tables.document} section tables; keep one`);
    }
  }
  return { text: lines.join('\n'), problems, differences };
}

/** Puts paragraphs at the top of a section, after its heading; undefined when there is no such section. */
function prependToSection(text: string, section: string, paragraphs: readonly string[]): string | undefined {
  const heading = new RegExp(`^## ${section}\\. .*$`, 'm').exec(text);
  if (!heading) return undefined;
  const at = heading.index + heading[0].length;
  return `${text.slice(0, at)}\n\n${paragraphs.join('\n\n')}${text.slice(at)}`;
}

/** The problems a document's header and change log have (a stamp needs both). */
function shapeProblems(file: string, text: string | undefined): string[] {
  if (text === undefined) return [`${file}: missing`];
  if (text.includes('\r\n')) return [crlf(file)];
  const problems: string[] = [];
  if (!statusVersion(text)) {
    problems.push(`${file}: no line "**Status:** vX.Y (<note>) · **Last updated:** YYYY-MM-DD"`);
  }
  if (!changeLogBounds(text)) problems.push(`${file}: no "## <n>. Change log" section`);
  return problems;
}

export interface StampOptions {
  /** The branch's own issue: a fragment of another issue is refused (stale, left by another branch). */
  issue?: number;
}

/** Everything a stamp would write on `date`; throws SpecDocsError, writing nothing, on any problem. */
export function stamp(repo: RepoReader, config: SpecDocsConfig, date: string, options: StampOptions = {}): StampResult {
  if (!DATE.test(date)) throw new SpecDocsError([`the date must be YYYY-MM-DD, not "${date}"`]);
  const { fragments, problems } = readFragments(repo, config);
  const { issue } = options;
  if (issue !== undefined) {
    for (const fragment of fragments.filter((candidate) => candidate.issue !== issue)) {
      problems.push(
        `${fragment.file}: belongs to issue #${String(fragment.issue)}, not to this branch's #${String(issue)} (left by another branch?); remove it, or pass --all to stamp it`,
      );
    }
  }
  const texts = new Map(config.documents.map((name) => [name, repo.read(documentPath(config, name))]));
  for (const name of config.documents) problems.push(...shapeProblems(documentPath(config, name), texts.get(name)));
  const counts = texts.get(config.countsDocument) ?? '';
  for (const [label, written] of writtenCounts(counts, config)) {
    if (written === undefined) problems.push(`${documentPath(config, config.countsDocument)}: no count row "${label}"`);
  }
  const tablesDocument = config.scenarioTables?.document ?? '';
  problems.push(...(scenarioTables(repo, config, texts.get(tablesDocument) ?? '')?.problems ?? []));
  for (const fragment of fragments) {
    const { section } = fragment;
    if (section && !prependToSection(texts.get(fragment.document) ?? '', section.name, [])) {
      problems.push(`${documentPath(config, fragment.document)}: no section "## ${section.name}." for ${fragment.file}`);
    }
  }
  if (problems.length > 0) throw new SpecDocsError(problems);

  const updated = new Map(texts as Map<string, string>);
  const versions = new Map<string, string>();
  for (const name of config.documents) {
    const text = updated.get(name) ?? '';
    const own = fragments.filter((fragment) => fragment.document === name);
    if (own.length === 0) {
      versions.set(name, statusVersion(text) ?? '');
      continue;
    }
    const version = nextVersion(statusVersion(text) ?? '');
    versions.set(name, version);
    const issues = [...new Set(own.map((fragment) => fragment.issue))].map((issue) => `#${String(issue)}`);
    const note = `Git Issue${issues.length > 1 ? 's' : ''} ${issues.join(', ')}`;
    const lines = own.flatMap((fragment) => fragment.lines.map((line) => `- ${date} — ${line.author} — ${line.sentence}`));
    let stamped = appendToChangeLog(
      text.replace(STATUS_LINE, `**Status:** ${version} (${note}) · **Last updated:** ${date}`),
      lines,
    );
    for (const section of new Set(own.flatMap((fragment) => (fragment.section ? [fragment.section.name] : [])))) {
      const entries = own.flatMap((fragment) =>
        fragment.section?.name === section ? [`**${fragment.section.title}, ${date}.**${fragment.section.text}`] : [],
      );
      stamped = prependToSection(stamped, section, entries) ?? stamped;
    }
    updated.set(name, stamped);
  }
  // Only a document stamped with a fragment changes (its change has a change-log line): its trace targets and, for
  // the TESTSPEC, its counts. Counts that would change in a document with no fragment are refused.
  const stamped = new Set(fragments.map((fragment) => fragment.document));
  for (const name of stamped) {
    updated.set(
      name,
      (updated.get(name) ?? '').replace(TRACE_LINE, (line) =>
        line.replace(/\b([A-Z]+) v\d+\.\d+/g, (cited, doc: string) =>
          versions.has(doc) ? `${doc} ${versions.get(doc) ?? ''}` : cited,
        ),
      ),
    );
  }
  const recounted = (name: string, text: string): void => {
    if (stamped.has(name)) updated.set(name, text);
    else if (text !== updated.get(name)) {
      throw new SpecDocsError([
        `${documentPath(config, name)}: the counts differ from the code and no ${name} fragment is pending; add a line saying so to ${config.fragmentsDir}/<issue>-${name.toLowerCase()}.md`,
      ]);
    }
  };
  let countsText = updated.get(config.countsDocument) ?? '';
  for (const [label, value] of countedValues(repo, config)) {
    countsText = countsText.replace(ROW(label), () => `| ${label} | ${value} |`);
  }
  recounted(config.countsDocument, countsText);
  const tables = scenarioTables(repo, config, updated.get(tablesDocument) ?? '');
  if (tables) recounted(tablesDocument, tables.text);

  const writes = new Map<string, string>();
  for (const name of config.documents) {
    const text = updated.get(name) ?? '';
    if (text !== texts.get(name)) writes.set(documentPath(config, name), text);
  }
  return { writes, removes: fragments.map((fragment) => fragment.file) };
}

export interface CheckOptions {
  /** The base branch's files, to find hand edits next to fragments. */
  base?: RepoReader;
  /** A pull request into `main`: any fragment left is a problem, and the counts are always checked. */
  requireStamped?: boolean;
}

/**
 * The problems `npm run specs:check` reports: malformed fragments and documents; counts that differ from the code
 * unless a fragment of the counts document is pending (the stamp will write them) and stamping is not required; with
 * `requireStamped`, every fragment left; and, given the base branch's reader on a branch with any fragment, a
 * document whose Status line or change log was changed by hand.
 */
export function check(repo: RepoReader, config: SpecDocsConfig, options: CheckOptions = {}): string[] {
  const { base, requireStamped = false } = options;
  const { fragments, problems } = readFragments(repo, config);
  if (requireStamped) {
    for (const file of repo.list(config.fragmentsDir).sort()) {
      if (file !== `${config.fragmentsDir}/README.md`) {
        problems.push(
          `${file}: not stamped; a pull request into main carries no fragment (run npm run specs:stamp on the branch before it merges into develop; a fragment already on develop needs a fix-up branch from develop that runs npm run specs:stamp -- --all)`,
        );
      }
    }
  }
  for (const name of config.documents) {
    problems.push(...shapeProblems(documentPath(config, name), repo.read(documentPath(config, name))));
  }
  const countsFile = documentPath(config, config.countsDocument);
  if (requireStamped || !fragments.some((fragment) => fragment.document === config.countsDocument)) {
    const written = writtenCounts(repo.read(countsFile) ?? '', config);
    for (const [label, counted] of countedValues(repo, config)) {
      const value = written.get(label);
      if (value === undefined) problems.push(`${countsFile}: no count row "${label}"`);
      else if (value !== counted) {
        problems.push(`${countsFile}: count "${label}": written "${value}", counted "${counted}" (run npm run specs:stamp)`);
      }
    }
  }
  const tables = scenarioTables(repo, config, repo.read(documentPath(config, config.scenarioTables?.document ?? '')) ?? '');
  if (tables) {
    problems.push(...tables.problems);
    const pending = fragments.some((fragment) => fragment.document === config.scenarioTables?.document);
    if (requireStamped || !pending) problems.push(...tables.differences);
  }
  // A branch with any fragment is under the new rule: no document's Status line or change log is edited by hand,
  // whether or not that document has a fragment.
  if (base && fragments.length > 0) {
    for (const name of config.documents) {
      const file = documentPath(config, name);
      const before = base.read(file);
      const now = repo.read(file);
      if (before === undefined || now === undefined) continue;
      const [was, is] = [statusVersion(before), statusVersion(now)];
      if (was !== is) {
        problems.push(
          `${file}: the **Status:** version was changed by hand (${was ?? '?'} → ${is ?? '?'}) next to fragments; leave it to npm run specs:stamp`,
        );
      } else if (STATUS_ANY.exec(before)?.[0] !== STATUS_ANY.exec(now)?.[0]) {
        problems.push(`${file}: the **Status:** line was changed by hand next to fragments; leave it to npm run specs:stamp`);
      }
      if (changeLog(before) !== changeLog(now)) {
        problems.push(`${file}: the change log was edited by hand next to fragments; write the line in a fragment`);
      }
    }
  }
  return problems;
}

// Counting helpers for the configuration.

/** Tracked files under `dirs` whose path matches `pattern`. */
export const filesMatching = (repo: RepoReader, dirs: readonly string[], pattern: RegExp): string[] =>
  dirs.flatMap((dir) => repo.tracked(dir)).filter((file) => pattern.test(file));

/** Lines matching `pattern` across `files`. */
export const linesMatching = (repo: RepoReader, files: readonly string[], pattern: RegExp): number =>
  files.reduce((sum, file) => sum + (repo.read(file) ?? '').split('\n').filter((line) => pattern.test(line)).length, 0);
