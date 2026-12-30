import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Router } from 'express';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { parse } from 'yaml';
import { featurePath } from '@test/support/test-app';
import { buildCms, recordsChanges, type Access } from '@/app';
import { createMockRepositories } from '@/shared/data/repositories';
import { contractOperation, NOT_RECORDED, NOT_RECORDED_TOOLS, RECORDED_WHEN_STORED, RECORDED_WHEN_STORED_TOOLS } from '../audit-log.coverage';
import { RECORD_TYPES, recordTypeOf } from '../audit-log.record-types';
import { AUDIT_KINDS } from '../audit-log.types';

const WRITE_METHODS = ['post', 'put', 'patch', 'delete'] as const;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** `METHOD /contract/path` of every route of a router (`route.path` and `route.methods` are public in Express 5). */
const operationsOf = (mountPath: string, router: Router): string[] => {
  const stack: unknown = (router as unknown as { stack?: unknown }).stack;
  if (!Array.isArray(stack)) return [];
  return stack.flatMap((layer: unknown) => {
    if (!isRecord(layer) || !isRecord(layer['route'])) return [];
    const { path: routePath, methods } = layer['route'];
    if (typeof routePath !== 'string' || !isRecord(methods)) return [];
    return Object.keys(methods)
      .filter((method) => method !== '_all')
      .map((method) => contractOperation(method, mountPath, routePath));
  });
};

/** The names that are listed twice, or start with another one that is a tool prefix. */
const overlapping = (names: string[]): string[] =>
  names.filter((name, i) => names.some((other, j) => j !== i && (name === other || (other.endsWith('_') && name.startsWith(other)))));

const steps: StepDefinitions = ({ given, then, and }) => {
  let documented: string[] = [];
  let accessOf = new Map<string, Access>();
  let writeTools: string[] = [];

  given(/^the contract document "(.*)" and the mounted routes$/, (file: string) => {
    const parsed: unknown = parse(readFileSync(path.resolve(__dirname, '../../../..', file), 'utf8'));
    if (!isRecord(parsed) || !isRecord(parsed['paths'])) throw new Error(`${file} has no paths`);
    documented = Object.entries(parsed['paths']).flatMap(([route, operations]) =>
      isRecord(operations) ? WRITE_METHODS.filter((method) => method in operations).map((method) => `${method.toUpperCase()} ${route}`) : [],
    );
    // At least the writes of a few features exist, or the checks below would pass on nothing.
    expect(documented.length).toBeGreaterThan(50);
    accessOf = new Map();
    for (const mount of buildCms({ repositories: createMockRepositories(), authProvider: 'mock' }).mounts) {
      for (const operation of operationsOf(mount.path, mount.router)) accessOf.set(operation, mount.access);
    }
  });

  then('every documented write on a mount that records nothing should be listed as not recorded', () => {
    const unlisted = documented.filter((operation) => {
      const access = accessOf.get(operation);
      // The contract test proves every documented route is mounted; one that is not is not this check's concern.
      return access !== undefined && !recordsChanges(access) && !(operation in NOT_RECORDED);
    });
    expect(unlisted).toEqual([]);
  });

  and('every operation listed as not recorded should be a documented write', () => {
    expect(Object.keys(NOT_RECORDED).filter((operation) => !documented.includes(operation))).toEqual([]);
  });

  and('every operation listed as not recorded should say why', () => {
    expect(Object.entries(NOT_RECORDED).filter(([, reason]) => reason.trim().length < 10)).toEqual([]);
  });

  // Git Issue #118 (merge-up with #55): a write that stores only sometimes is decided, documented and recorded otherwise.
  and('every operation listed as recorded only when it stores something should be a documented write on a mount that records changes, and say why', () => {
    const entries = Object.entries(RECORDED_WHEN_STORED);
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.filter(([operation]) => !documented.includes(operation) || !recordsChanges(accessOf.get(operation) ?? 'public'))).toEqual([]);
    expect(entries.filter(([, reason]) => reason.trim().length < 10)).toEqual([]);
  });

  // The other half (each write tool's sample call leaves one entry, unless listed) is mcp.authorization.mcp.feature.
  given('the registered MCP tools', () => {
    writeTools = buildCms({ repositories: createMockRepositories(), authProvider: 'mock' })
      .mcp.tools()
      .filter((tool) => tool.requires !== 'read')
      .map((tool) => tool.name);
    expect(writeTools.length).toBeGreaterThan(10);
  });

  then('every tool listed as not recorded should be a registered write tool', () => {
    expect(Object.keys(NOT_RECORDED_TOOLS).filter((tool) => !writeTools.includes(tool))).toEqual([]);
  });

  and('every tool listed as not recorded should say why', () => {
    expect(Object.entries(NOT_RECORDED_TOOLS).filter(([, reason]) => reason.trim().length < 10)).toEqual([]);
  });

  and('every tool listed as recorded only when it stores something should be a registered write tool, and say why', () => {
    const entries = Object.entries(RECORDED_WHEN_STORED_TOOLS);
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.filter(([tool, reason]) => !writeTools.includes(tool) || reason.trim().length < 10)).toEqual([]);
  });

  // Git Issue #171: a new mount or tool gets its kind in `RECORD_TYPES`, or the screen's filter would miss its changes.
  then('every documented write that is recorded should have a kind of record', () => {
    const recorded = documented.filter((operation) => recordsChanges(accessOf.get(operation) ?? 'public') && !(operation in NOT_RECORDED));
    expect(recorded.length).toBeGreaterThan(50);
    expect(recorded.filter((operation) => recordTypeOf({ kind: 'change', operation }) === null)).toEqual([]);
  });

  and('every write tool that is recorded should have a kind of record', () => {
    expect(writeTools.filter((tool) => !(tool in NOT_RECORDED_TOOLS) && recordTypeOf({ kind: 'change', operation: tool }) === null)).toEqual([]);
  });

  and('every kind of entry but a change should have a kind of record', () => {
    expect(AUDIT_KINDS.filter((kind) => recordTypeOf({ kind, operation: null }) === null)).toEqual(['change']);
  });

  and('no mount or tool prefix should belong to two kinds of record', () => {
    expect(overlapping(Object.values(RECORD_TYPES).flatMap(({ mounts, tools }) => [...mounts, ...tools]))).toEqual([]);
  });

  and('no kind of entry should belong to two kinds of record', () => {
    expect(overlapping(Object.values(RECORD_TYPES).flatMap(({ kinds }) => [...kinds]))).toEqual([]);
  });

  and('a prefix that starts with another one should be found, whichever is listed first', () => {
    expect(overlapping(['library_media_', 'apps_', 'library_'])).toEqual(['library_media_']);
    expect(overlapping(['library_', 'apps_', 'library_media_'])).toEqual(['library_media_']);
    expect(overlapping(['words', 'words'])).toEqual(['words', 'words']);
    expect(overlapping(['engines', 'engine-slugs', 'engines_'])).toEqual([]);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'audit-log.coverage.feature'))], [steps]);
