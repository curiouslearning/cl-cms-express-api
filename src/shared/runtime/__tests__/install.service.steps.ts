import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';

const root = path.resolve(__dirname, '../../../..');

/**
 * Packages allowed to run code at install time, each with the reason it needs no C++ build tools. A new package
 * that runs install-time code fails the check until it is reviewed and added here.
 */
export const REVIEWED_INSTALL_SCRIPTS: Record<string, string> = {
  '@parcel/watcher':
    'install runs scripts/build-from-source.js, which calls node-gyp only when npm_config_build_from_source=true; otherwise the prebuilt @parcel/watcher-<platform> package is used',
  esbuild: 'postinstall only selects and verifies the prebuilt @esbuild/<platform> binary; no compiler',
  protobufjs:
    'postinstall (scripts/postinstall.js) only reads package.json files and prints a version-scheme warning; no compiler. Transitive through @google-cloud/cloud-sql-connector (spec 013)',
  'unrs-resolver': 'postinstall only selects the prebuilt @unrs/resolver-binding-<platform> binary; no compiler',
  fsevents:
    'macOS only (os: darwin) and an optional dependency of tsx and vite: never installed on Windows or Linux, and on macOS a failed node-gyp build of an optional dependency does not fail npm ci',
};
// Limitation: entries match by package name only, at any install path and any version. A different version (or a
// second copy nested under another package) with a new native build would pass unreviewed. Re-review an entry
// when its package is upgraded.

export interface LockedPackage {
  hasInstallScript?: boolean;
}

export interface PackageOnDisk {
  hasBindingGyp: boolean;
  scripts: Partial<Record<'install' | 'preinstall' | 'postinstall', string>>;
}

/** `node_modules/a/node_modules/@b/c` → `@b/c`. */
export const packageName = (installPath: string): string => installPath.slice(installPath.lastIndexOf('node_modules/') + 'node_modules/'.length);

/**
 * Locked packages that run code at install time and are not on the allow-list. A package runs install-time code
 * when the lockfile says so (`hasInstallScript`), or when, on disk, it has an install, preinstall or postinstall
 * script, or ships a `binding.gyp` (npm then runs `node-gyp rebuild` itself, even with `"gypfile": false`). A
 * flagged package that is not on disk (for example a platform-optional one) cannot be inspected, so it is reported
 * too; the allow-list is the only way out.
 */
export function unreviewedInstallScripts(
  packages: Record<string, LockedPackage>,
  readPackage: (installPath: string) => PackageOnDisk | undefined,
  allowList: Record<string, string> = REVIEWED_INSTALL_SCRIPTS,
): string[] {
  const offenders: string[] = [];
  for (const [installPath, locked] of Object.entries(packages)) {
    if (installPath === '') continue;
    const name = packageName(installPath);
    if (name in allowList) continue;
    const onDisk = readPackage(installPath);
    const { install, preinstall, postinstall } = onDisk?.scripts ?? {};
    const scripts = [install, preinstall, postinstall].filter((script) => script !== undefined);
    if (onDisk === undefined && locked.hasInstallScript) offenders.push(`${name}: install script, not on disk to inspect`);
    else if (onDisk?.hasBindingGyp && !install && !preinstall) offenders.push(`${name}: binding.gyp → implicit node-gyp rebuild`);
    else if (scripts.some((script) => /node-gyp/.test(script))) offenders.push(`${name}: install script calls node-gyp`);
    else if (onDisk?.hasBindingGyp || scripts.length > 0 || locked.hasInstallScript) offenders.push(`${name}: unreviewed install script`);
  }
  return offenders;
}

const readFromDisk = (installPath: string): PackageOnDisk | undefined => {
  const dir = path.join(root, installPath);
  if (!existsSync(path.join(dir, 'package.json'))) return undefined;
  const pkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as { scripts?: PackageOnDisk['scripts'] };
  return { hasBindingGyp: existsSync(path.join(dir, 'binding.gyp')), scripts: pkg.scripts ?? {} };
};

const steps: StepDefinitions = ({ given, then }) => {
  let lockedPackages: Record<string, LockedPackage> = {};
  let synthetic: { name: string; locked: LockedPackage; disk: PackageOnDisk | undefined } | undefined;

  given(/^the packages locked in "(.*)"$/, (file: string) => {
    const lock = JSON.parse(readFileSync(path.join(root, file), 'utf8')) as { packages: Record<string, LockedPackage> };
    lockedPackages = lock.packages;
    // Guard against a vacuous pass when node_modules is missing.
    const onDisk = Object.keys(lockedPackages).filter((key) => key !== '' && readFromDisk(key) !== undefined);
    expect(onDisk.length).toBeGreaterThan(100);
  });

  then('every package that runs code at install time should be on the reviewed allow-list', () => {
    expect(unreviewedInstallScripts(lockedPackages, readFromDisk)).toEqual([]);
  });

  then('every entry on the reviewed allow-list should still be locked', () => {
    const locked = new Set(Object.keys(lockedPackages).map(packageName));
    expect(Object.keys(REVIEWED_INSTALL_SCRIPTS).filter((name) => !locked.has(name))).toEqual([]);
  });

  given(/^a locked package "(.*)" with (an install script|no install flag)$/, (name: string, flag: string) => {
    synthetic = { name, locked: flag === 'an install script' ? { hasInstallScript: true } : {}, disk: undefined };
  });

  given(/^on disk it (.*)$/, (shape: string) => {
    if (!synthetic) throw new Error('No locked package yet');
    const binding = shape.startsWith('ships a binding.gyp');
    const script = /runs "(.*)" on (install|preinstall|postinstall)$/.exec(shape);
    if (shape === 'is missing') synthetic.disk = undefined;
    else if (script?.[1] && script[2]) synthetic.disk = { hasBindingGyp: binding, scripts: { [script[2]]: script[1].replace(/\\\|/g, '|') } };
    else if (shape.endsWith('no install script')) synthetic.disk = { hasBindingGyp: binding, scripts: {} };
    else throw new Error(`Unknown package shape "${shape}"`);
  });

  then(/^the install check should report it as (a violation|fine)$/, (verdict: string) => {
    if (!synthetic) throw new Error('No locked package yet');
    const { name, locked, disk } = synthetic;
    const found = unreviewedInstallScripts({ [`node_modules/${name}`]: locked }, () => disk);
    expect(found).toHaveLength(verdict === 'a violation' ? 1 : 0);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'install.service.feature'))], [steps]);
