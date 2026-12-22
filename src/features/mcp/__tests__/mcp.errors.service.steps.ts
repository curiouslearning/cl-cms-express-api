import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { z } from 'zod';
import { featurePath } from '@test/support/test-app';
import type { Role } from '@/shared/auth/auth';
import {
  BadRequestError,
  CodedConflictError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  PayloadTooLargeError,
  ReferencedError,
  UnauthorizedError,
  UnprocessableEntityError,
  UnsupportedMediaTypeError,
  ValidationError,
} from '@/shared/http/errors';
import { createMcpRegistry, withNextStep, type McpRegistry, type Requires, type TokenPermission, type TouchedField, type ToolResult } from '../index';
import { capturingLogger, makeContext, makeTool } from './mcp.test-support';

const THROWERS: Record<string, () => Error> = {
  ValidationError: () => new ValidationError('Bad value', [{ path: ['x'], message: 'no' }]),
  BadRequestError: () => new BadRequestError('Bad value'),
  UnsupportedMediaTypeError: () => new UnsupportedMediaTypeError('Bad value'),
  PayloadTooLargeError: () => new PayloadTooLargeError('Bad value'),
  NotFoundError: () => new NotFoundError('Bad value'),
  ConflictError: () => new ConflictError('Bad value'),
  CodedConflictError: () => new CodedConflictError('SCHEMA_REVISION_CONFLICT', 'Bad value'),
  ReferencedError: () => new ReferencedError('This asset', 2),
  ForbiddenError: () => new ForbiddenError('Bad value'),
  UnauthorizedError: () => new UnauthorizedError('Bad value'),
  'plain Error': () => new Error('secret cause'),
  // What drizzle and pg throw: the message carries the statement and its parameters (emails, asset text).
  'database error': () => Object.assign(new Error('Failed query: insert into users values ($1) params: alice@example.org'), { name: 'DrizzleQueryError', code: '23505' }),
  ZodError: () => {
    const parsed = z.object({ x: z.string('secret cause') }).safeParse({ x: 1 });
    return parsed.success ? new Error('unreachable') : parsed.error;
  },
  UnprocessableEntityError: () => new UnprocessableEntityError('SECRET_CAUSE', 'secret cause'),
  'ConflictError with its own next step': () =>
    withNextStep(new CodedConflictError('SOME_CONFLICT', 'Bad value', { kept: true }), 'Use the other tool instead.'),
  'ForbiddenError with no next step': () => withNextStep(new ForbiddenError('Only a person can do this'), null),
};

const steps: StepDefinitions = ({ given, when, then }) => {
  let registry: McpRegistry;
  let logs: ReturnType<typeof capturingLogger>;
  let result: ToolResult | undefined;
  let remembered: string;
  let runs: number;
  let lastInput: string;
  let lastEmail: string;
  let ctxTouched: string[];
  let writes: { tool: string; userId: string; email: string; tokenId: unknown; ids: readonly string[] }[];
  let writeDone: boolean;
  let doneBeforeAnswer: boolean | undefined;

  beforeEach(() => {
    logs = capturingLogger();
    writes = [];
    writeDone = false;
    doneBeforeAnswer = undefined;
    registry = createMcpRegistry({
      resolvePrincipal: () => Promise.resolve(null),
      logger: logs.logger,
      // Git Issue #118: the write port finishes a tick later, so a call that did not wait for it would answer first.
      onWrite: async ({ tool, user, tokenId, ids }) => {
        await new Promise((resolve) => setImmediate(resolve));
        writes.push({ tool, userId: user.id, email: user.email, tokenId, ids });
        writeDone = true;
      },
    });
    result = undefined;
    remembered = '';
    runs = 0;
    lastInput = '';
    lastEmail = '';
    ctxTouched = [];
  });

  const failure = () => {
    if (!result?.isError) throw new Error(`expected an error, got ${JSON.stringify(result)}`);
    return result;
  };

  given(/^a registered tool "(.*)" that requires "(read|upload|edit|admin)" and echoes its input$/, (name: string, requires: Requires) => {
    registry.register({ tools: [makeTool(name, requires)] });
  });

  given(/^a registered tool "(.*)" that requires "(read|upload|edit|admin)" and counts its calls$/, (name: string, requires: Requires) => {
    registry.register({
      tools: [
        makeTool(name, requires, {
          inputSchema: z.object({ text: z.string() }).strict(),
          handler: () => {
            runs += 1;
            return Promise.resolve({ echoed: null });
          },
        }),
      ],
    });
  });

  given(/^a registered tool "(.*)" that requires "(read|upload|edit|admin)" and returns the wrong shape$/, (name: string, requires: Requires) => {
    registry.register({
      tools: [
        makeTool(name, requires, {
          outputSchema: z.object({ name: z.string() }),
          handler: () => Promise.resolve({ name: 42, internal: 'secret-value' }),
        }),
      ],
    });
  });

  given(/^a registered tool "(.*)" that requires "(read|upload|edit|admin)" and returns an extra internal field$/, (name: string, requires: Requires) => {
    registry.register({
      tools: [
        makeTool(name, requires, {
          outputSchema: z.object({ name: z.string() }),
          handler: () => Promise.resolve({ name: 'kitabu', internalColumn: 'secret-value' }),
        }),
      ],
    });
  });

  given(/^a registered tool "(.*)" that requires "(read|upload|edit|admin)" whose handler throws an? (.*)$/, (name: string, requires: Requires, kind: string) => {
    const make = THROWERS[kind];
    if (!make) throw new Error(`unknown error kind ${kind}`);
    registry.register({
      tools: [
        makeTool(name, requires, {
          handler: () => {
            throw make();
          },
        }),
      ],
    });
  });

  given(/^a registered tool "(.*)" that requires "(read|upload|edit|admin)" and touches the assets "(.*)" and "(.*)"$/, (name: string, requires: Requires, a: string, b: string) => {
    registry.register({
      tools: [
        makeTool(name, requires, {
          handler: (ctx) => {
            ctx.touched([a, b]);
            return Promise.resolve({ echoed: true });
          },
        }),
      ],
    });
  });

  /** `records` is a JSON list of `[ids, as?]` calls to `ctx.touched`, made in order before the handler returns (or throws). */
  given(
    /^a registered tool "(.*)" that requires "(read|upload|edit|admin)" and records (\[.*\])( then throws a ConflictError)?$/,
    (name: string, requires: Requires, json: string, throws: string | undefined) => {
      const calls = JSON.parse(json) as [string[], string?][];
      registry.register({
        tools: [
          makeTool(name, requires, {
            handler: (ctx) => {
              // The field names come from the scenario: some are deliberately not `TouchedField`s.
              for (const [ids, as] of calls) ctx.touched(ids, as as TouchedField | undefined);
              if (throws) throw new ConflictError('Bad value');
              return Promise.resolve({ echoed: true });
            },
          }),
        ],
      });
    },
  );

  when(
    /^an? "(upload|edit)" token owned by an? "(admin|user|contributor)" calls "(.*)" with (.*)$/,
    async (permission: TokenPermission, role: Role, name: string, json: string) => {
      lastInput = json;
      const ctx = makeContext(permission, role, { touched: (ids) => ctxTouched.push(...ids) });
      lastEmail = ctx.user.email;
      result = await registry.callTool(ctx, name, JSON.parse(json));
      doneBeforeAnswer ??= writes.length > 0 ? writeDone : undefined;
    },
  );

  then(/^the write port should have been told once: tool "(.*)", the token's owner, the token's id and the ids "(.*)"$/, (tool: string, ids: string) => {
    expect(writes).toHaveLength(1);
    const ctx = makeContext('edit', 'admin');
    expect(writes[0]).toEqual({ tool, userId: ctx.user.id, email: ctx.user.email, tokenId: ctx.tokenId, ids: ids.split(',') });
  });

  then('the write port should have finished before the call answered', () => {
    expect(doneBeforeAnswer).toBe(true);
  });

  then('the write port should not have been told', () => {
    expect(writes).toEqual([]);
  });

  then(/^the call should succeed with (.*)$/, (json: string) => {
    expect(result).toEqual({ structuredContent: JSON.parse(json) as unknown });
  });

  then(/^the call should fail with "(.*)"$/, (code: string) => {
    expect(failure().code).toBe(code);
  });

  then('I remember the failure message', () => {
    remembered = failure().message;
  });

  then('the failure message should be the one I remembered', () => {
    expect(failure().message).toBe(remembered);
  });

  then(/^the failure message should not contain "(.*)"$/, (text: string) => {
    expect(failure().message).not.toContain(text);
  });

  then(/^the failure message should be "(.*)"$/, (text: string) => {
    expect(failure().message).toBe(text);
  });

  then(/^the failure message should start with "(.*)"$/, (text: string) => {
    expect(failure().message.startsWith(text)).toBe(true);
  });

  then('the failure message should end with a hint sentence', () => {
    const { message } = failure();
    // "<REST message>. <Hint sentence>." : the hint is the last sentence and is not the REST message itself.
    const sentences = message.split(/(?<=\.)\s+/);
    expect(sentences.length).toBeGreaterThanOrEqual(2);
    expect(message.endsWith('.')).toBe(true);
  });

  then('the failure details should list a path and a message for each issue', () => {
    const details = failure().details as { path: unknown[]; message: string }[];
    expect(details.length).toBeGreaterThanOrEqual(2);
    for (const issue of details) {
      expect(Array.isArray(issue.path)).toBe(true);
      expect(typeof issue.message).toBe('string');
    }
  });

  then(/^the failure details should be (.*)$/, (json: string) => {
    expect(failure().details).toEqual(JSON.parse(json));
  });

  then(/^the handler should have run (\d+) times$/, (count: string) => {
    expect(runs).toBe(Number(count));
  });

  then(/^the cause should be logged at error level with the tool "(.*)" and the token id$/, (tool: string) => {
    const line = logs.lines.find((entry) => entry['level'] === 'error');
    expect(line).toMatchObject({ tool, tokenId: 'token-1' });
    expect(JSON.stringify(line)).toContain('secret cause');
  });

  then(/^the output mismatch should be logged at error level with the tool "(.*)", the token id and the issue paths$/, (tool: string) => {
    const line = logs.lines.find((entry) => entry['level'] === 'error');
    expect(line).toMatchObject({ tool, tokenId: 'token-1', issues: [{ path: ['name'] }] });
  });

  then(/^the log line should not contain "(.*)"$/, (text: string) => {
    expect(JSON.stringify(logs.lines.filter((entry) => entry['level'] === 'error'))).not.toContain(text);
  });

  const deniedLines = () => logs.lines.filter((entry) => entry['msg'] === 'mcp tool denied');

  then(/^there should be exactly (\d+) "mcp tool denied" warnings?$/, (count: string) => {
    expect(deniedLines()).toHaveLength(Number(count));
  });
  then(/^there should be exactly 1 "mcp tool denied" warning with tool "(.*)", the token id and the reason "(.*)"$/, (tool: string, reason: string) => {
    expect(deniedLines()).toHaveLength(1);
    expect(deniedLines()[0]).toMatchObject({ level: 'warn', tool, tokenId: 'token-1' });
    expect(String(deniedLines()[0]?.['reason'])).toContain(reason);
  });
  then(/^no log line should contain "(.*)"$/, (text: string) => {
    expect(JSON.stringify(logs.lines)).not.toContain(text);
  });
  then(/^the error should be logged with its name "(.*)" and code "(.*)"$/, (name: string, code: string) => {
    const line = logs.lines.find((entry) => entry['level'] === 'error');
    expect(line?.['err']).toMatchObject({ name, code });
  });
  then(/^the last denied warning should have the tool "(.*)"$/, (tool: string) => {
    expect(deniedLines().at(-1)).toMatchObject({ tool });
  });

  const writeLines = () => logs.lines.filter((entry) => entry['msg'] === 'mcp tool write');

  then(/^there should be exactly (\d+) "mcp tool write" log lines?$/, (count: string) => {
    expect(writeLines()).toHaveLength(Number(count));
  });

  then(
    /^the write log line should have tool "(.*)", the token id, assetIds "(.*)" and ok (true|false)$/,
    (tool: string, ids: string, ok: string) => {
      expect(writeLines()[0]).toMatchObject({
        level: 'info',
        tool,
        tokenId: 'token-1',
        assetIds: ids === '' ? [] : ids.split(','),
        ok: ok === 'true',
      });
    },
  );

  then("the write log line should not contain the input, the owner's email or a crmcp_ token", () => {
    const line = JSON.stringify(writeLines()[0]);
    expect(line).not.toContain('crmcp_');
    expect(line).not.toContain(lastEmail);
    expect(line).not.toContain(lastInput);
    expect(ctxTouched).toEqual(['id-1', 'id-2']);
  });
  then(/^the write log line should have the field "(.*)" equal to (.*)$/, (field: string, json: string) => {
    expect(writeLines()[0]?.[field]).toEqual(JSON.parse(json));
  });

  then(/^the error log line should have the tool "(.*)", the token id and mention "(.*)"$/, (tool: string, text: string) => {
    const line = logs.lines.find((entry) => entry['level'] === 'error');
    expect(line).toMatchObject({ tool, tokenId: 'token-1' });
    expect(JSON.stringify(line)).toContain(text);
  });

  then(/^the write log line should not have the field "(.*)"$/, (field: string) => {
    expect(writeLines()).toHaveLength(1);
    // The line's own fields are always there with their own values; a subject must never overwrite them.
    const own: Record<string, string> = { tokenId: 'token-1', msg: 'mcp tool write' };
    if (field in own) expect(writeLines()[0]?.[field]).toBe(own[field]);
    else expect(writeLines()[0]).not.toHaveProperty(field);
  });

  then("the write log line should not contain the input or the owner's email", () => {
    const line = JSON.stringify(writeLines()[0]);
    expect(line).not.toContain('crmcp_');
    expect(line).not.toContain(lastEmail);
    expect(line).not.toContain(lastInput);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'mcp.errors.service.feature'))], [steps]);
