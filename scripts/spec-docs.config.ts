// This repository's settings for the spec-documents script (Git Issue #137; the engine is spec-docs.ts). A copy of the
// script in another repository changes only this file.
import { filesMatching, linesMatching, type SpecDocsConfig } from './spec-docs';

const TEST_ROOTS = ['src', 'test'];
const FEATURES = /\.feature$/;
// Gherkin's synonyms: `Example:` is a scenario, `Scenario Template:` an outline (`Examples:` is neither).
const SCENARIO = /^\s*(Scenario|Example|Scenario Outline|Scenario Template):/;
const OUTLINE = /^\s*(Scenario Outline|Scenario Template):/;
const STEP_FILES = /\.steps\.ts$/;
// Keep these two in step with jest.config.ts (testMatch, testPathIgnorePatterns) and jest.db.config.ts (testMatch);
// a scenario compares them with what Jest lists.
const NPM_TEST = (file: string): boolean => STEP_FILES.test(file) && !/\.db\.steps\.ts$/.test(file);
const TEST_DB = (file: string): boolean =>
  /\.db\.steps\.ts$/.test(file) || /^src\/shared\/db\/.*\.steps\.ts$/.test(file) || /\.api\.steps\.ts$/.test(file);
const MCP_CATALOGUE = 'docs/mcp-tools.md';

/** What the entry says when git does not see a repository here (the two ways a gate container gets there). */
export const NOT_A_REPOSITORY =
  'not in a git repository as git sees it, and the counts are taken from the files git tracks. In a container: a git worktree\'s .git points outside the mount (mount the main repository\'s .git at the same path), or git refuses a repository owned by another user as "dubious ownership" (git config --global --add safe.directory \'*\'); env.README.md gives a command that works';

/** What the entry and the scenarios say when `git` is not on the PATH (the slim gate image has none). */
export const GIT_MISSING =
  'the gate container needs git: git is not on the PATH; install it as env.README.md shows ("Local Postgres": apt-get install git)';
const MCP_ENTRY = /^### `[^`]+`\s*$/;

export const specDocsConfig: SpecDocsConfig = {
  specsDir: 'docs/specs',
  documents: ['PRD', 'DEVSPEC', 'UISPEC', 'TESTSPEC'],
  fragmentsDir: 'docs/specs/changes',
  countsDocument: 'TESTSPEC',
  scenarioTables: {
    document: 'TESTSPEC',
    fileSuffix: '.feature',
    files: (repo) => filesMatching(repo, TEST_ROOTS, FEATURES),
    count: (text) => {
      const lines = text.split('\n');
      return { all: lines.filter((line) => SCENARIO.test(line)).length, outlines: lines.filter((line) => OUTLINE.test(line)).length };
    },
  },
  sectionFragments: [{ document: 'TESTSPEC', section: '42' }],
  countRows: [
    {
      label: 'Feature files',
      value: (repo) => `${String(filesMatching(repo, TEST_ROOTS, FEATURES).length)} (\`*.feature\` under \`src/\` and \`test/\`)`,
    },
    {
      label: 'Scenario lines',
      value: (repo) => {
        const features = filesMatching(repo, TEST_ROOTS, FEATURES);
        const lines = linesMatching(repo, features, SCENARIO);
        const outlines = linesMatching(repo, features, OUTLINE);
        return `${String(lines)}, of which ${String(outlines)} are \`Scenario Outline\` (each outline runs once per \`Examples\` row, so Jest reports more tests)`;
      },
    },
    {
      label: 'Step files',
      value: (repo) => {
        const steps = filesMatching(repo, TEST_ROOTS, STEP_FILES);
        return `${String(steps.length)} \`*.steps.ts\`: ${String(steps.filter(NPM_TEST).length)} run in \`npm test\`, ${String(steps.filter(TEST_DB).length)} run in \`npm run test:db\` (some run in both)`;
      },
    },
    {
      label: 'MCP tools',
      value: (repo) =>
        `${String(linesMatching(repo, [MCP_CATALOGUE], MCP_ENTRY))} (entries in \`${MCP_CATALOGUE}\`, which \`mcp.contract.feature\` keeps equal to the registered tools)`,
    },
  ],
};

/** The step files each run selects, for the scenario that compares them with Jest's own list. */
export const stepFileRuns = { npmTest: NPM_TEST, testDb: TEST_DB };
