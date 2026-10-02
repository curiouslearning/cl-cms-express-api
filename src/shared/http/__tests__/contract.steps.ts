import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Router } from 'express';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { parse } from 'yaml';
import { featurePath, MIGRATIONS_DIR } from '@test/support/test-app';
import { buildCms, type Access } from '@/app';
import { createMockRepositories } from '@/shared/data/repositories';
import { createDb } from '@/shared/db/client';

const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

type SecurityRequirement = Record<string, unknown>;

interface Operation {
  security?: SecurityRequirement[];
  'x-roles'?: unknown;
}

interface Contract {
  security?: SecurityRequirement[];
  paths: Record<string, Partial<Record<(typeof HTTP_METHODS)[number], Operation>>>;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** `/api/x/:id` → `/api/x/{id}` and drops a trailing slash. */
const toContractPath = (mountPath: string, routePath: string): string => {
  const joined = routePath === '/' ? mountPath : `${mountPath}${routePath}`;
  // `:id` params and Express 5 named wildcards (`*path`) both become OpenAPI `{name}` params.
  return joined.replace(/[:*](\w+)/g, '{$1}');
};

/** Reads `stack[].route` from an Express 5 router: `route.path` and `route.methods` are public. */
const routesOf = (router: Router): { path: string; methods: string[] }[] => {
  const stack: unknown = (router as unknown as { stack?: unknown }).stack;
  if (!Array.isArray(stack)) return [];
  return stack.flatMap((layer: unknown) => {
    if (!isRecord(layer) || !isRecord(layer['route'])) return [];
    const { path: routePath, methods } = layer['route'];
    if (typeof routePath !== 'string' || !isRecord(methods)) return [];
    return [{ path: routePath, methods: Object.keys(methods).filter((m) => m !== '_all') }];
  });
};

/** How the contract classifies an operation's security, to compare with a mount's access level. */
const accessOf = (security: SecurityRequirement[]): Access | 'unknown' => {
  const schemes = security.map((requirement) => Object.keys(requirement).sort().join('+')).sort();
  if (schemes.length === 0) return 'public';
  if (schemes.join(',') === 'bearerAuth,cookieAuth') return 'signed-in';
  if (schemes.join(',') === 'cookieAuth') return 'session';
  return 'unknown';
};

const steps: StepDefinitions = ({ given, then }) => {
  let contract: Contract;
  /** `METHOD path` → access level of the mount that serves it. */
  let mounted: Map<string, Access>;

  const documented = (): Map<string, Operation> => {
    const operations = new Map<string, Operation>();
    for (const [route, item] of Object.entries(contract.paths)) {
      for (const method of HTTP_METHODS) {
        const operation = item[method];
        if (operation) operations.set(`${method.toUpperCase()} ${route}`, operation);
      }
    }
    return operations;
  };

  given(/^the contract in "(.*)"$/, (file: string) => {
    const parsed: unknown = parse(readFileSync(path.resolve(__dirname, '../../../..', file), 'utf8'));
    if (!isRecord(parsed) || !isRecord(parsed['paths'])) throw new Error(`${file} has no paths`);
    contract = parsed as unknown as Contract;
  });

  given('the routes the server mounts', () => {
    const handle = createDb(':memory:', MIGRATIONS_DIR);
    try {
      const { mounts } = buildCms({ db: handle.db, repositories: createMockRepositories(), authProvider: 'mock' });
      mounted = new Map();
      for (const mount of mounts) {
        for (const route of routesOf(mount.router)) {
          for (const method of route.methods) {
            mounted.set(`${method.toUpperCase()} ${toContractPath(mount.path, route.path)}`, mount.access);
          }
        }
      }
    } finally {
      handle.close();
    }
    // Guard against a vacuous pass if route discovery ever stops working.
    expect(mounted.size).toBeGreaterThan(40);
  });

  then('every mounted route should be in the contract', () => {
    const inContract = documented();
    expect([...mounted.keys()].filter((key) => !inContract.has(key)).sort()).toEqual([]);
  });

  then('every route in the contract should be mounted', () => {
    expect([...documented().keys()].filter((key) => !mounted.has(key)).sort()).toEqual([]);
  });

  then("each operation's security should match the access level of its mount", () => {
    const mismatches: string[] = [];
    for (const [key, operation] of documented()) {
      const expected = mounted.get(key);
      if (!expected) continue;
      const actual = accessOf(operation.security ?? contract.security ?? []);
      if (actual !== expected) mismatches.push(`${key}: contract says ${actual}, server mounts it as ${expected}`);
    }
    expect(mismatches).toEqual([]);
  });

  then('every operation should declare its roles', () => {
    const missing = [...documented()].filter(([, operation]) => !Array.isArray(operation['x-roles'])).map(([key]) => key);
    expect(missing).toEqual([]);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'contract.feature'))], [steps]);
