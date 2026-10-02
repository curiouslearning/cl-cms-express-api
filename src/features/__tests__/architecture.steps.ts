import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';

const root = path.resolve(__dirname, '../../..');

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === 'node_modules' ? [] : sourceFiles(full);
    return full.endsWith('.ts') ? [full] : [];
  });

const steps: StepDefinitions = ({ then }) => {
  then(/^every folder under "(.*)" should have an "(.*)"$/, (dir: string, file: string) => {
    const base = path.join(root, dir);
    const missing = readdirSync(base)
      .filter((name) => name !== '__tests__' && statSync(path.join(base, name)).isDirectory())
      .filter((name) => !existsSync(path.join(base, name, file)));
    expect(missing).toEqual([]);
  });

  then('no file outside a feature should import "@/features/<feature>/<file>"', () => {
    const offenders: string[] = [];
    for (const file of [...sourceFiles(path.join(root, 'src')), ...sourceFiles(path.join(root, 'test'))]) {
      const rel = path.relative(root, file).split(path.sep).join('/');
      const own = /^src\/features\/([^/]+)\//.exec(rel)?.[1];
      for (const match of readFileSync(file, 'utf8').matchAll(/from '@\/features\/([^/']+)\/([^']+)'/g)) {
        if (match[1] !== own) offenders.push(`${rel} imports @/features/${String(match[1])}/${String(match[2])}`);
      }
    }
    expect(offenders).toEqual([]);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'architecture.feature'))], [steps]);
