import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { isMap, isScalar, isSeq, parse, parseDocument } from 'yaml';
import { featurePath } from '@test/support/test-app';
import { buildCms, type Access } from '@/app';
import { requireSession, ROLES, STAFF_ROLES } from '@/shared/auth/auth';
import { createMockRepositories } from '@/shared/data/repositories';

const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

type SecurityRequirement = Record<string, unknown>;

interface Operation {
  security?: SecurityRequirement[];
  'x-roles'?: unknown;
  responses?: unknown;
}

interface Contract {
  security?: SecurityRequirement[];
  paths: Record<string, Partial<Record<(typeof HTTP_METHODS)[number], Operation>>>;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** What a document holds at a path of keys; undefined where there is nothing. */
const getAt = (value: unknown, keys: string[]): unknown => keys.reduce<unknown>((at, key) => (isRecord(at) ? at[key] : undefined), value);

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

/** Roles a guard handler allows, as tagged by `requireRole`; undefined for any other handler. */
const guardRoles = (handle: unknown): string[] | undefined => {
  if (typeof handle !== 'function') return undefined;
  const roles: unknown = (handle as { allowedRoles?: unknown }).allowedRoles;
  return Array.isArray(roles) ? roles.filter((r): r is string => typeof r === 'string') : undefined;
};

const intersect = (a: string[] | undefined, b: string[] | undefined): string[] | undefined =>
  a === undefined ? b : b === undefined ? a : a.filter((role) => b.includes(role));

/**
 * The roles each route lets through: router-level guards (`router.use(requireRole(...))`) that precede the route,
 * intersected with the guards in the route's own handler stack. Undefined = no role guard.
 */
const routeRolesOf = (router: Router): Map<string, string[] | undefined> => {
  const result = new Map<string, string[] | undefined>();
  const stack: unknown = (router as unknown as { stack?: unknown }).stack;
  if (!Array.isArray(stack)) return result;
  let routerLevel: string[] | undefined;
  for (const layer of stack as unknown[]) {
    if (!isRecord(layer)) continue;
    const route = layer['route'];
    if (!isRecord(route)) {
      routerLevel = intersect(routerLevel, guardRoles(layer['handle']));
      continue;
    }
    const { path: routePath, methods, stack: routeStack } = route;
    if (typeof routePath !== 'string' || !isRecord(methods) || !Array.isArray(routeStack)) continue;
    let roles = routerLevel;
    for (const inner of routeStack as unknown[]) {
      if (isRecord(inner)) roles = intersect(roles, guardRoles(inner['handle']));
    }
    for (const method of Object.keys(methods).filter((m) => m !== '_all')) {
      result.set(`${method.toUpperCase()} ${routePath}`, roles);
    }
  }
  return result;
};

/** True for a handler tagged by `requireSession()`. */
const isSessionGuard = (handle: unknown): boolean =>
  typeof handle === 'function' && (handle as { sessionOnly?: unknown }).sessionOnly === true;

/**
 * The access level each route really has (spec 024): its mount's, raised to `session` on a `signed-in` mount when a
 * router-level `requireSession()` precedes the route or the route's own handler stack has one.
 */
const routeAccessOf = (router: Router, mountAccess: Access): Map<string, Access> => {
  const result = new Map<string, Access>();
  const stack: unknown = (router as unknown as { stack?: unknown }).stack;
  if (!Array.isArray(stack)) return result;
  let routerLevel = false;
  for (const layer of stack as unknown[]) {
    if (!isRecord(layer)) continue;
    const route = layer['route'];
    if (!isRecord(route)) {
      routerLevel ||= isSessionGuard(layer['handle']);
      continue;
    }
    const { path: routePath, methods, stack: routeStack } = route;
    if (typeof routePath !== 'string' || !isRecord(methods) || !Array.isArray(routeStack)) continue;
    const guarded = routerLevel || (routeStack as unknown[]).some((inner) => isRecord(inner) && isSessionGuard(inner['handle']));
    const access: Access = guarded && mountAccess === 'signed-in' ? 'session' : mountAccess;
    for (const method of Object.keys(methods).filter((m) => m !== '_all')) result.set(`${method.toUpperCase()} ${routePath}`, access);
  }
  return result;
};

/** How the contract classifies an operation's security, to compare with a mount's access level. */
const accessOf = (security: SecurityRequirement[]): Access | 'unknown' => {
  const schemes = security.map((requirement) => Object.keys(requirement).sort().join('+')).sort();
  if (schemes.length === 0) return 'public';
  if (schemes.join(',') === 'bearerAuth,cookieAuth') return 'signed-in';
  if (schemes.join(',') === 'cookieAuth') return 'session';
  if (schemes.join(',') === 'bearerAuth') return 'token';
  return 'unknown';
};

/** Every documented operation of a contract, keyed `METHOD /path`. */
const documentedIn = (doc: Contract): Map<string, Operation> => {
  const operations = new Map<string, Operation>();
  for (const [route, item] of Object.entries(doc.paths)) {
    for (const method of HTTP_METHODS) {
      const operation = item[method];
      if (operation) operations.set(`${method.toUpperCase()} ${route}`, operation);
    }
  }
  return operations;
};

/** The operations whose documented security differs from the access level the server mounts them with. */
const securityMismatches = (doc: Contract, mounted: Map<string, Access>): string[] => {
  const mismatches: string[] = [];
  for (const [key, operation] of documentedIn(doc)) {
    const expected = mounted.get(key);
    if (!expected) continue;
    const actual = accessOf(operation.security ?? doc.security ?? []);
    if (actual !== expected) mismatches.push(`${key}: contract says ${actual}, server mounts it as ${expected}`);
  }
  return mismatches;
};

/**
 * The OpenAPI and JSON Schema keywords the contract uses. A new one is added here when the contract starts to use it, and
 * to `NAME_MAPS` too when its value maps names of our own.
 */
const KEYWORDS = new Set(
  `openapi info version title servers url paths components securitySchemes schemas security scheme
  get put post patch delete tags operationId summary description deprecated x-roles parameters requestBody responses
  name in required schema content headers encoding contentType example examples
  type format enum const default properties additionalProperties propertyNames items oneOf allOf $ref
  minimum maximum minLength maxLength minItems maxItems minProperties maxProperties pattern`.split(/\s+/),
);
/** Keywords whose value maps names of our own (a path, a property, a status) to objects. */
const NAME_MAPS = new Set(['paths', 'securitySchemes', 'schemas', 'parameters', 'properties', 'responses', 'headers', 'content', 'encoding']);
/** Keywords whose value is data, not contract. */
const DATA = new Set(['example', 'examples', 'default', 'const', 'enum']);

/**
 * The keys that are not keywords, or have no value, by their path. In `{ description: One, two }` the comma ends the text, and YAML reads
 * `two` as a key of its own: the description is cut and a stray key is left. When that key is itself a keyword, or sits
 * among names of our own, its missing value gives it away.
 */
const unknownKeys = (node: unknown, at: string[] = [], named = false): string[] => {
  // A security requirement's keys are the names of schemes.
  if (isSeq(node)) return at.at(-1) === 'security' ? [] : node.items.flatMap((item, index) => unknownKeys(item, [...at, String(index)]));
  if (!isMap(node)) return [];
  return node.items.flatMap(({ key: name, value }) => {
    const key = String(name);
    const here = [...at, key];
    // A key alone (`{ a, b }`) has no value node, `b:` an empty one.
    const missing = value == null || (isScalar(value) && value.value === null && value.source === '');
    // Data may be a written `null` (`default: null`); a keyword or a name of ours may not.
    if (!named && DATA.has(key)) return missing ? [here.join(' > ')] : [];
    if (missing || (isScalar(value) && value.value === null) || (!named && !KEYWORDS.has(key))) return [here.join(' > ')];
    return unknownKeys(value, here, !named && NAME_MAPS.has(key));
  });
};

const CLOSES: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

/** A half-open range, `[from, to)` or `(from, to]`: the only brackets that are meant to close with the other kind. */
const HALF_OPEN = /\[[^[\]()]*,[^[\]()]*\)|\([^[\]()]*,[^[\]()]*\]/g;

/** Whether every bracket closes in order, half-open ranges aside, and the backticks come in pairs. */
const isBalanced = (text: string): boolean => {
  const open: string[] = [];
  for (const char of text.replace(HALF_OPEN, '')) {
    if (Object.values(CLOSES).includes(char)) open.push(char);
    else if (char in CLOSES && open.pop() !== CLOSES[char]) return false;
  }
  return open.length === 0 && text.split('`').length % 2 === 1;
};

/**
 * The descriptions and summaries that are cut short, by their path. In an unquoted `One (#63)` YAML reads ` #` as the
 * start of a comment, so the text ends there. A comment meant as one looks the same (`Costs # of items`), so it goes on a
 * line of its own. A bracket or a backtick left open is what other cuts leave behind.
 */
const cutTexts = (node: unknown, at: string[] = [], named = false): string[] => {
  if (isSeq(node)) return node.items.flatMap((item, index) => cutTexts(item, [...at, String(index)]));
  if (!isMap(node)) return [];
  return node.items.flatMap(({ key: name, value }) => {
    const key = String(name);
    const here = [...at, key];
    if (!named && DATA.has(key)) return [];
    if (!named && (key === 'description' || key === 'summary') && isScalar(value)) {
      const commented = value.type === 'PLAIN' && value.comment != null;
      return commented || !isBalanced(String(value.value)) ? [here.join(' > ')] : [];
    }
    return cutTexts(value, here, !named && NAME_MAPS.has(key));
  });
};

const steps: StepDefinitions = ({ given, when, then }) => {
  let contract: Contract;
  /** The document as written, before YAML drops its comments. */
  let source: string;
  /** `METHOD path` → access level of the mount that serves it. */
  let mounted: Map<string, Access>;
  /**
   * `METHOD path` → roles its guards allow: every role the mount lets in (staff, plus the reviewers where it is opened to
   * them, Git Issue #61) when the route has no role guard of its own; none for public.
   */
  let guarded: Map<string, string[]>;

  const documented = (): Map<string, Operation> => documentedIn(contract);

  given(/^the contract in "(.*)"$/, (file: string) => {
    source = readFileSync(path.resolve(__dirname, '../../../..', file), 'utf8');
    const parsed: unknown = parse(source);
    if (!isRecord(parsed) || !isRecord(parsed['paths'])) throw new Error(`${file} has no paths`);
    contract = parsed as unknown as Contract;
  });

  given('the routes the server mounts', () => {
    {
      const { mounts } = buildCms({ repositories: createMockRepositories(), authProvider: 'mock' });
      mounted = new Map();
      guarded = new Map();
      for (const mount of mounts) {
        for (const [key, roles] of routeRolesOf(mount.router)) {
          const [method = '', routePath = ''] = key.split(' ');
          const letIn: readonly string[] = mount.reviewers === true ? ROLES : STAFF_ROLES;
          const allowed = mount.access === 'public' ? [] : (intersect(roles, [...letIn]) ?? []);
          guarded.set(`${method} ${toContractPath(mount.path, routePath)}`, [...allowed].sort());
        }
        for (const [key, access] of routeAccessOf(mount.router, mount.access)) {
          const [method = '', routePath = ''] = key.split(' ');
          mounted.set(`${method} ${toContractPath(mount.path, routePath)}`, access);
        }
      }
    }
    // Guard against a vacuous pass if route discovery ever stops working.
    expect(mounted.size).toBeGreaterThan(40);
  });

  let sample: Map<string, Access>;

  given(
    'a signed-in mount with a session-guarded route, an unguarded route, and routes after a router-level session guard',
    () => {
      const noop = (): void => undefined;
      const router = Router();
      router.post('/guarded', requireSession(), noop);
      router.post('/open', noop);
      router.use(requireSession());
      router.get('/after', noop);
      sample = routeAccessOf(router, 'signed-in');
    },
  );

  then('the guarded route and the routes after the router-level guard should be session, the unguarded route signed-in', () => {
    expect(Object.fromEntries(sample)).toEqual({ 'POST /guarded': 'session', 'POST /open': 'signed-in', 'GET /after': 'session' });
  });

  then('every mounted route should be in the contract', () => {
    const inContract = documented();
    expect([...mounted.keys()].filter((key) => !inContract.has(key)).sort()).toEqual([]);
  });

  then('every route in the contract should be mounted', () => {
    expect([...documented().keys()].filter((key) => !mounted.has(key)).sort()).toEqual([]);
  });

  then("each operation's security should match the access level of its mount", () => {
    expect(securityMismatches(contract, mounted)).toEqual([]);
  });

  // Spec 032 AC17: documenting a session-only operation with bearer security must fail the check above.
  let mutated: Contract;

  given(/^the contract documents "(\w+) (\S+)" with (.+)$/, (method: string, route: string, schemes: string) => {
    mutated = structuredClone(contract);
    const operation = mutated.paths[route]?.[method.toLowerCase() as (typeof HTTP_METHODS)[number]];
    if (!operation) throw new Error(`${method} ${route} is not documented`);
    operation.security = schemes.split(', ').map((name) => ({ [name]: [] }));
  });

  then(/^the security check should report "(.*)"$/, (key: string) => {
    expect(securityMismatches(mutated, mounted).filter((mismatch) => mismatch.startsWith(`${key}:`))).toHaveLength(1);
  });

  then("each operation's x-roles should equal the roles its mounted guards allow", () => {
    const mismatches: string[] = [];
    for (const [key, operation] of documented()) {
      const allowed = guarded.get(key);
      // Never skip silently: an operation whose guard could not be derived (or without x-roles) is a mismatch.
      if (!allowed) {
        mismatches.push(`${key}: no mounted route found to derive its role guard from`);
        continue;
      }
      if (!Array.isArray(operation['x-roles'])) {
        mismatches.push(`${key}: no x-roles`);
        continue;
      }
      const declared = (operation['x-roles'] as unknown[]).map(String).sort();
      if (declared.join(',') !== allowed.join(',')) {
        mismatches.push(`${key}: contract x-roles [${declared.join(', ')}], server allows [${allowed.join(', ')}]`);
      }
    }
    expect(mismatches).toEqual([]);
  });

  then('every operation whose path has a parameter should document a 400 response', () => {
    // Express decodes path parameters, so a malformed escape (`%E0`, `%ZZ`) is a 400 on every such route.
    const withParams = [...documented()].filter(([key]) => key.includes('{'));
    expect(withParams.length).toBeGreaterThan(0);
    const missing = withParams.filter(([, operation]) => !isRecord(operation.responses) || !('400' in operation.responses)).map(([key]) => key);
    expect(missing).toEqual([]);
  });

  then(/^the "(.*)" mount should be a token mount whether MCP is on or off, with its POST documented$/, (mountPath: string) => {
    for (const enabled of [true, false]) {
      const { mounts } = buildCms({
        repositories: createMockRepositories(),
        authProvider: 'mock',
        mcp: { enabled, rateMax: 120, writeRateMax: 30 },
      });
      const mount = mounts.find((m) => m.path === mountPath);
      expect(mount?.access).toBe('token');
      expect(mount?.enabled).toBe(enabled);
      expect(routesOf(mount?.router as Router).some((route) => route.methods.includes('post'))).toBe(true);
    }
    expect(documented().has(`POST ${mountPath}`)).toBe(true);
  });

  // Git Issue #62: the review flow's switch works as MCP_ENABLED does, so the contract is the same in both states.
  then(/^the "(.*)" mount should have the same documented routes whether reviewers are on or off, served only when on$/, (mountPath: string) => {
    const expected = [...documented().keys()].filter((key) => key.split(' ')[1]?.startsWith(mountPath)).sort();
    expect(expected.length).toBeGreaterThan(0);
    for (const reviewersEnabled of [true, false]) {
      const { mounts } = buildCms({ repositories: createMockRepositories(), authProvider: 'mock', reviewersEnabled });
      const mount = mounts.find((m) => m.path === mountPath);
      expect(mount?.enabled).toBe(reviewersEnabled);
      const routes = routesOf(mount?.router as Router).flatMap((route) =>
        route.methods.map((method) => `${method.toUpperCase()} ${toContractPath(mountPath, route.path)}`),
      );
      expect(routes.sort()).toEqual(expected);
    }
  });
  then(/^every operation under "(.*)" should say it answers 404 while "(.*)" is off$/, (mountPath: string, setting: string) => {
    const shared = getAt(contract, ['components', 'responses']);
    const silent = [...documented()].filter(([key, { responses }]) => {
      if (!key.split(' ')[1]?.startsWith(mountPath)) return false;
      const answer = getAt(responses, ['404']);
      const name = String(getAt(answer, ['$ref'])).replace('#/components/responses/', '');
      return !String(getAt(getAt(shared, [name]) ?? answer, ['description'])).includes(`\`${setting}\` is off`);
    });
    expect(silent.map(([key]) => key)).toEqual([]);
  });

  // Spec 110 (spec 032's check covered the revisions folder only): the error codes the API sends, read from its
  // source. A code counts when it is the first string an error's constructor or the error handler's envelope gets,
  // in any quotes, after an optional status (a number or a variable); in the error handler every code written counts,
  // because it also picks codes by status.
  // Test folders are left out (their helpers make up codes). A code passed as a variable is not seen, so a code is
  // written as a string where its error is built (DEVSPEC 7.2): today only CodedConflictError and
  // UnprocessableEntityError (whose callers give the string), OAuthError (not the envelope) and the state machine's
  // MCP tool (which passes on INVALID_TRANSITION) take a code as a variable. Checking both ways keeps either check
  // from passing on an empty search.
  const ERROR_HANDLER = 'src/shared/http/error-handler.ts';
  const CODE_ARGUMENT = /\b(?:super|AppError|CodedConflictError|UnprocessableEntityError|envelope)\(\s*(?:[^,'"`()]+,\s*)?(['"`])([A-Z][A-Z0-9_]+)\1/g;
  const CODE_LITERAL = /(['"`])([A-Z][A-Z0-9_]+)\1/g;

  /** The codes `pattern` finds in `text` (each match's second group: the code without its quotes). */
  const codesIn = (text: string, pattern: RegExp): string[] => [...text.matchAll(pattern)].flatMap((match) => (match[2] ? [match[2]] : []));

  /** Every `.ts` file under `dir`, in every folder but the `__tests__` ones. */
  const sourceFiles = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sourceFiles(file);
      return entry.name.endsWith('.ts') ? [file] : [];
    });

  let sentCodes: string[] = [];

  given(/^the error codes the API sends, read from "(.*)" with the tests left out$/, (folder: string) => {
    const root = path.resolve(__dirname, '../../../..');
    const codes = new Set<string>();
    for (const file of sourceFiles(path.join(root, folder))) {
      const pattern = path.relative(root, file).split(path.sep).join('/') === ERROR_HANDLER ? CODE_LITERAL : CODE_ARGUMENT;
      for (const code of codesIn(readFileSync(file, 'utf8'), pattern)) codes.add(code);
    }
    sentCodes = [...codes].sort();
    // Each scenario stands on its own: an empty search would pass "each of them should be in the enum".
    expect(sentCodes.length).toBeGreaterThan(0);
  });

  let foundCodes: string[] = [];

  // Gherkin turns `\n` in a table cell into a line break, so the source may span lines.
  when(/^the error codes are read from the source ([\s\S]*)$/, (source: string) => {
    foundCodes = codesIn(source, CODE_ARGUMENT);
  });

  then(/^the codes found should be "(.*)"$/, (found: string) => {
    expect(foundCodes).toEqual(found === '' ? [] : found.split(', '));
  });

  /** The `Error` schema's `code` enum. */
  const errorCodeEnum = (): unknown[] => {
    const doc = contract as unknown as Record<string, unknown>;
    const at = (value: unknown, key: string): unknown => (isRecord(value) ? value[key] : undefined);
    const codeSchema = at(at(at(at(at(at(doc['components'], 'schemas'), 'Error'), 'properties'), 'error'), 'properties'), 'code');
    const documented = at(codeSchema, 'enum');
    if (!Array.isArray(documented)) throw new Error('The Error schema has no code enum');
    return documented;
  };

  then("each of them should be in the Error schema's code enum", () => {
    const documented = errorCodeEnum();
    expect(sentCodes.filter((code) => !documented.includes(code))).toEqual([]);
  });

  then("every code in the Error schema's code enum should be one of them", () => {
    expect(errorCodeEnum().filter((code) => typeof code !== 'string' || !sentCodes.includes(code))).toEqual([]);
  });

  then('every key of the contract should be an OpenAPI or JSON Schema keyword', () => {
    expect(unknownKeys(parseDocument(source).contents)).toEqual([]);
  });

  let unknown: string[] = [];

  when(/^the keys of the contract (.*) are checked$/, (yaml: string) => {
    unknown = unknownKeys(parseDocument(yaml).contents);
  });

  then(/^the unknown keys should be "(.*)"$/, (keys: string) => {
    expect(unknown).toEqual(keys === '' ? [] : [keys]);
  });

  then('no description or summary of the contract should be cut short', () => {
    expect(cutTexts(parseDocument(source).contents)).toEqual([]);
  });

  let cut: string[] = [];

  // Gherkin turns `\n` in a table cell into a line break, which ends a YAML comment.
  when(/^the texts of the contract ([\s\S]*) are checked$/, (yaml: string) => {
    cut = cutTexts(parseDocument(yaml).contents);
  });

  then(/^the texts cut short should be "(.*)"$/, (keys: string) => {
    expect(cut).toEqual(keys === '' ? [] : [keys]);
  });

  then('every operation should declare its roles', () => {
    const missing = [...documented()].filter(([, operation]) => !Array.isArray(operation['x-roles'])).map(([key]) => key);
    expect(missing).toEqual([]);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'contract.feature'))], [steps]);
