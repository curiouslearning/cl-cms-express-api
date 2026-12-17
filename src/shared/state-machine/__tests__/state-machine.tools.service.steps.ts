import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { z } from 'zod';
import { featurePath } from '@test/support/test-app';
import { createMcpRegistry, type ListedTool, type McpRegistry, type TokenPermission, type ToolContext, type ToolResult } from '@/features/mcp';
import { NotFoundError } from '@/shared/http/errors';
import { createLogger } from '@/shared/http/logging';
import { changeStatusTool, defineStateMachine } from '../index';

/** A second machine, made up for these scenarios: a review life cycle with a final state and a target refused to AI. */
const reviewStatus = defineStateMachine({
  states: ['pending', 'approved', 'rejected', 'published'] as const,
  transitions: { pending: ['approved', 'rejected'], approved: ['published', 'pending'], rejected: ['pending'], published: [] },
  stateMeta: { published: { label: 'Published', pickable: false } },
  transitionMeta: {
    'pending->approved': { label: 'Approve' },
    'pending->rejected': { label: 'Reject', confirm: 'The author is told why.' },
    'approved->published': { label: 'Publish' },
    'approved->pending': { label: 'Reopen' },
    'rejected->pending': { label: 'Reopen' },
  },
});
type ReviewStatus = (typeof reviewStatus.states)[number];

/** `r1` → a fixed UUID, so scenarios read well and the id schema still checks a real UUID. */
const uuidOf = (name: string): string => `00000000-0000-4000-8000-${name.replace(/\D/g, '').padStart(12, '0')}`;

const reviewOutput = z.object({ reviewId: z.string(), status: reviewStatus.schema });

const steps: StepDefinitions = ({ given, when, then }) => {
  let registry: McpRegistry;
  let lines: Record<string, unknown>[];
  let reviews: Map<string, ReviewStatus>;
  let calls: { reviewId: string; to: ReviewStatus }[];
  let existenceChecks: number;
  let listed: ListedTool[];
  let result: ToolResult | undefined;

  const build = (overrides: { requires?: 'upload' | 'edit'; destructive?: boolean; domain?: string; checkExists?: boolean } = {}) =>
    changeStatusTool({
      domain: overrides.domain ?? 'reviews',
      noun: 'review',
      machine: reviewStatus,
      id: z.object({ reviewId: z.uuid() }),
      changeStatus: ({ reviewId }, to) => {
        calls.push({ reviewId, to });
        const from = reviews.get(reviewId);
        if (from === undefined) return Promise.reject(new NotFoundError(`Review "${reviewId}" not found`));
        reviewStatus.assertTransition(from, to, `review "${reviewId}"`);
        reviews.set(reviewId, to);
        return Promise.resolve({ reviewId, status: to });
      },
      output: reviewOutput,
      description: 'Reviews are checked by a person.',
      blockedTargets: { states: ['published'], reason: 'Publishing is a human decision' },
      subject: { field: 'reviewId', of: ({ reviewId }) => reviewId },
      ...(overrides.checkExists === false
        ? {}
        : {
            assertExists: ({ reviewId }: { reviewId: string }) => {
              existenceChecks += 1;
              return reviews.has(reviewId) ? Promise.resolve() : Promise.reject(new NotFoundError(`Review "${reviewId}" not found`));
            },
          }),
      ...(overrides.requires ? { requires: overrides.requires } : {}),
      ...(overrides.destructive === undefined ? {} : { destructive: overrides.destructive }),
    });

  const context = (permission: TokenPermission): ToolContext => ({
    user: { id: 'c2000000-0000-4000-8000-000000000001', email: 'admin@example.org', role: 'admin', credential: 'bearer' },
    role: 'admin',
    ownerRole: 'admin',
    tokenId: 'token-1',
    permission,
    publicBase: 'https://api.example.org',
    ownerKey: 'admin@example.org',
    touched: () => undefined,
  });

  beforeEach(() => {
    lines = [];
    const logger = createLogger({ level: 'debug', write: (line) => lines.push(JSON.parse(line) as Record<string, unknown>) });
    registry = createMcpRegistry({ resolvePrincipal: () => Promise.resolve(null), logger });
    reviews = new Map();
    calls = [];
    existenceChecks = 0;
    listed = [];
    result = undefined;
  });

  const tool = (): ListedTool => {
    const found = listed.find((t) => t.name === 'reviews_change_status');
    if (!found) throw new Error('reviews_change_status is not listed');
    return found;
  };
  const failure = () => {
    if (!result?.isError) throw new Error(`expected an error, got ${JSON.stringify(result)}`);
    return result;
  };
  const writeLine = () => lines.find((line) => line['msg'] === 'mcp tool write');

  given(/^a "(.*)" tool built from the review machine, refusing "(.*)" to AI clients$/, () => {
    registry.register({ tools: [build()] });
  });
  given(/^an? "(.*)" tool built from the review machine without an existence check$/, (name: string) => {
    registry.register({ tools: [build({ domain: name.replace(/_change_status$/, ''), checkExists: false })] });
  });
  given(/^the review "(.*)" is "(.*)"$/, (name: string, status: ReviewStatus) => {
    reviews.set(uuidOf(name), status);
  });

  when(/^I list the tools as an? "(upload|edit)" token owned by an "admin"$/, (permission: TokenPermission) => {
    listed = registry.listTools(context(permission));
  });
  when(/^an? "(upload|edit)" token calls it for the review "(.*)" with status "(.*)"$/, async (permission: TokenPermission, name: string, status: string) => {
    result = await registry.callTool(context(permission), 'reviews_change_status', { reviewId: uuidOf(name), status });
  });
  when(/^an "edit" token calls "(.*)" for the review "(.*)" with status "(.*)"$/, async (tool: string, name: string, status: string) => {
    result = await registry.callTool(context('edit'), tool, { reviewId: uuidOf(name), status });
  });
  when(/^an "edit" token calls it with (\{.*\})$/, async (json: string) => {
    result = await registry.callTool(context('edit'), 'reviews_change_status', JSON.parse(json));
  });

  then(/^the tool "(.*)" should take the properties "(.*)", both required$/, (_name: string, names: string) => {
    const schema = tool().inputSchema as { properties?: Record<string, unknown>; required?: string[] };
    expect(Object.keys(schema.properties ?? {}).sort()).toEqual(names.split(',').sort());
    expect([...(schema.required ?? [])].sort()).toEqual(names.split(',').sort());
  });
  then(/^its "(.*)" enum should be "(.*)"$/, (field: string, values: string) => {
    const schema = tool().inputSchema as { properties?: Record<string, { enum?: string[] }> };
    expect(schema.properties?.[field]?.enum).toEqual(values.split(','));
  });
  then(/^it should be titled "(.*)"$/, (title: string) => {
    expect(tool().title).toBe(title);
  });
  then(/^it should be annotated readOnly (true|false), destructive (true|false), idempotent (true|false)$/, (r: string, d: string, i: string) => {
    expect(tool().annotations).toEqual({ readOnlyHint: r === 'true', destructiveHint: d === 'true', idempotentHint: i === 'true' });
  });
  then(/^its description should include "(.*)"$/, (text: string) => {
    expect(tool().description).toContain(text);
  });
  then(/^its description should not include "(.*)"$/, (text: string) => {
    expect(tool().description).not.toContain(text);
  });
  then(/^the tool "(.*)" should not be listed$/, (name: string) => {
    expect(listed.map((t) => t.name)).not.toContain(name);
  });
  then(/^the call should succeed with the review "(.*)" "(.*)"$/, (name: string, status: string) => {
    expect(result).toEqual({ structuredContent: { reviewId: uuidOf(name), status } });
  });
  then(/^the call should fail with "(.*)"$/, (code: string) => {
    expect(failure().code).toBe(code);
  });
  then(/^the failure message should include "(.*)"$/, (text: string) => {
    expect(failure().message).toContain(text);
  });
  then(/^the failure message should be "(.*)"$/, (text: string) => {
    expect(failure().message).toBe(text);
  });
  then(/^the failure message should not include "(.*)"$/, (text: string) => {
    expect(failure().message).not.toContain(text);
  });
  then(/^the existence check should have run (\d+) times?$/, (count: string) => {
    expect(existenceChecks).toBe(Number(count));
  });
  then(/^the failure details should be (.*)$/, (json: string) => {
    expect(failure().details).toEqual(JSON.parse(json));
  });
  then(/^the service should have been called (\d+) times?(?: with the review "(.*)" and "(.*)")?$/, (count: string, name?: string, to?: string) => {
    expect(calls).toHaveLength(Number(count));
    if (name !== undefined) expect(calls[0]).toEqual({ reviewId: uuidOf(name), to });
  });
  then(/^the write log line should name the review "(.*)" with ok (true|false)$/, (name: string, ok: string) => {
    expect(writeLine()).toMatchObject({ tool: 'reviews_change_status', tokenId: 'token-1', assetIds: [], reviewId: uuidOf(name), ok: ok === 'true' });
  });
  then(/^a tool built with requires "upload" and destructive true should have those settings$/, () => {
    const built = build({ requires: 'upload', destructive: true });
    expect(built.requires).toBe('upload');
    expect(built.annotations.destructiveHint).toBe(true);
  });
  then(/^building a tool whose id input has a "status" field should fail mentioning "(.*)"$/, (text: string) => {
    expect(() =>
      changeStatusTool({
        domain: 'odd',
        noun: 'odd',
        machine: reviewStatus,
        id: z.object({ status: z.string() }),
        changeStatus: () => Promise.resolve({}),
        output: z.object({}),
      }),
    ).toThrow(text);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'state-machine.tools.service.feature'))], [steps]);
