import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';

const root = path.resolve(__dirname, '../../../..');

interface PackageJson {
  scripts?: Record<string, string>;
}

const steps: StepDefinitions = ({ given, then }) => {
  let installed: string[] = [];

  given(/^the packages locked in "(.*)"$/, (file: string) => {
    const lock = JSON.parse(readFileSync(path.join(root, file), 'utf8')) as { packages: Record<string, unknown> };
    // Keys are install paths ("node_modules/x", "node_modules/a/node_modules/b"); "" is the project itself.
    installed = Object.keys(lock.packages).filter((key) => key !== '' && existsSync(path.join(root, key, 'package.json')));
    // Guard against a vacuous pass when node_modules is missing.
    expect(installed.length).toBeGreaterThan(100);
  });

  then(/^none of them should ship a "binding.gyp" without an install script$/, () => {
    const implicitBuilds = installed.filter((dir) => {
      if (!existsSync(path.join(root, dir, 'binding.gyp'))) return false;
      const pkg = JSON.parse(readFileSync(path.join(root, dir, 'package.json'), 'utf8')) as PackageJson;
      // npm adds `node-gyp rebuild` when the package defines neither script. It does so even for
      // `"gypfile": false` (observed with better-sqlite3@13 and npm 10), so that flag is not trusted.
      return !pkg.scripts?.['install'] && !pkg.scripts?.['preinstall'];
    });
    expect(implicitBuilds).toEqual([]);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'install.service.feature'))], [steps]);
