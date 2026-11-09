import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { forbiddenSdkImports } from './mcp.architecture';

const root = path.resolve(__dirname, '../../../..');

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : full.endsWith('.ts') ? [full] : [];
  });

const steps: StepDefinitions = ({ then }) => {
  then(/^package.json should pin "(.*)" to the version the lockfile resolves, without a range$/, (name: string) => {
    const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as { dependencies: Record<string, string> };
    const lock = JSON.parse(readFileSync(path.join(root, 'package-lock.json'), 'utf8')) as { packages: Record<string, { version?: string }> };
    const resolved = lock.packages[`node_modules/${name}`]?.version;
    expect(resolved).toMatch(/^\d+\.\d+\.\d+$/);
    expect(pkg.dependencies[name]).toBe(resolved);
  });
  then(/^no file under "(.*)" should import a forbidden SDK module$/, (dir: string) => {
    const offenders = walk(path.join(root, dir)).flatMap((file) => (forbiddenSdkImports(readFileSync(file, 'utf8')).length > 0 ? [path.relative(root, file)] : []));
    expect(offenders).toEqual([]);
  });
  then(/^the source "(.*)" should be reported as (a violation|fine)$/, (source: string, verdict: string) => {
    expect(forbiddenSdkImports(source)).toHaveLength(verdict === 'a violation' ? 1 : 0);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'mcp.dependencies.feature'))], [steps]);
