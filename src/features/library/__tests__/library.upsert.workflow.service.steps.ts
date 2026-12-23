import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { UPSERT_STEPS } from '../mcp/library.upsert.workflow';

const root = path.resolve(__dirname, '../../../..');
const read = (file: string): string => readFileSync(path.join(root, file), 'utf8');
/** The text under `## <heading>` up to the next `## ` heading. */
const sectionOf = (markdown: string, heading: string): string | undefined => {
  const lines = markdown.split('\n');
  const start = lines.findIndex((line) => line.trim() === `## ${heading}`);
  if (start === -1) return undefined;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^## /.test(line));
  return (end === -1 ? rest : rest.slice(0, end)).join('\n');
};
const walk = (dir: string): string[] =>
  readdirSync(path.join(root, dir)).flatMap((name) => {
    const full = path.posix.join(dir, name);
    if (statSync(path.join(root, full)).isDirectory()) return name === '__tests__' ? [] : walk(full);
    return full.endsWith('.ts') ? [full] : [];
  });

/** The text of the object-literal method `name: (` ... up to the next top-level method of the same literal. */
const methodBodies = (source: string, names: readonly string[]): string[] =>
  names.map((name) => {
    const start = source.search(new RegExp(`^\\s{4}${name}: (async )?\\(`, 'm'));
    if (start < 0) throw new Error(`No method ${name}`);
    const rest = source.slice(start + 1);
    const end = rest.search(/^\s{4}[a-zA-Z]+: (async )?\(|^ {2}\};/m);
    return end < 0 ? rest : rest.slice(0, end);
  });

const PHONICS_BATCH = ['insertPhonemes', 'updatePhonemes', 'insertGraphemes', 'updateGraphemes', 'insertGraphemeSounds', 'updateGraphemeSounds', 'insertWords', 'updateWords', 'insertWordSegments', 'registryFacts', 'lockAssets', 'nextSoundOrders'];
const TEXT_BATCH = ['insertMany', 'updateMany', 'findMany', 'lockMany'];

const steps: StepDefinitions = ({ then }) => {
  then(/^the workflow runs these steps in order: "(.*)"$/, (names: string) => {
    expect([...UPSERT_STEPS].join(', ')).toBe(names);
  });
  then('the workflow class declares those steps as methods in that order', () => {
    const source = read('src/features/library/mcp/library.upsert.workflow.ts');
    const positions = UPSERT_STEPS.map((step) => source.search(new RegExp(`^  (private )?(async )?${step}\\(`, 'm')));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });
  then('the catalogue documents those steps in that order', () => {
    const section = sectionOf(read('docs/mcp-tools.md'), 'The upsert workflow');
    expect(section).toBeDefined();
    const positions = UPSERT_STEPS.map((step) => (section ?? '').indexOf(`\`${step}\``));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });
  then('no batch write method of a repository calls the registry writer', () => {
    const offenders: string[] = [];
    for (const file of ['src/features/phonics/phonics.repository.mock.ts', 'src/features/phonics/phonics.repository.postgres.ts']) {
      methodBodies(read(file), PHONICS_BATCH).forEach((body, i) => /registry\.|sync[A-Z]?[a-z]*\(/.test(body) && offenders.push(`${file}: ${PHONICS_BATCH[i] ?? ''}`));
    }
    for (const file of ['src/features/library/library.textassets.mock.ts', 'src/features/library/library.textassets.postgres.ts']) {
      methodBodies(read(file), TEXT_BATCH).forEach((body, i) => /writer\.|registry\./.test(body) && offenders.push(`${file}: ${TEXT_BATCH[i] ?? ''}`));
    }
    expect(offenders).toEqual([]);
  });
  then('no file under the library MCP tools calls the registry writer except the workflow', () => {
    const offenders = walk('src/features/library/mcp').filter(
      (file) => !file.endsWith('library.upsert.workflow.ts') && /\bregistry(Writer)?\.(register|touch|retire)\(/.test(read(file)),
    );
    expect(offenders).toEqual([]);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'library.upsert.workflow.service.feature'))], [steps]);
