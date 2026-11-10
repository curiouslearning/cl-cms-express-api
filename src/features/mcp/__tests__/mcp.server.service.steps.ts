import { EventEmitter } from 'node:events';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import type { Role } from '@/shared/auth/auth';
import { closeWhenDone, createMcpRegistry, createMcpServer, type McpRegistry, type TokenPermission, type ToolContext } from '../index';
import { capturingLogger, makeContext, makeTool } from './mcp.test-support';

type CallResult = { isError?: boolean; structuredContent?: unknown; content: { type: string; text: string }[] };

const steps: StepDefinitions = ({ given, when, then }) => {
  let registry: McpRegistry;
  let ctx: ToolContext;
  let client: Client | undefined;
  let listed: Awaited<ReturnType<Client['listTools']>>['tools'];
  let called: CallResult;
  let closed: string[];
  let response: EventEmitter;

  beforeEach(() => {
    registry = createMcpRegistry({ resolvePrincipal: () => Promise.resolve(null), logger: capturingLogger().logger });
    client = undefined;
    closed = [];
    response = new EventEmitter();
  });

  afterEach(async () => {
    await client?.close();
  });

  given('a registry with a read tool "probe_read" and an edit tool "probe_write"', () => {
    registry.register({ tools: [makeTool('probe_read', 'read'), makeTool('probe_write', 'edit')] });
  });

  given(/^an? "(upload|edit)" token context of an? "(user|contributor)"$/, (permission: TokenPermission, role: string) => {
    ctx = makeContext(permission, role as Role);
  });

  when('a client connects', async () => {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const server = createMcpServer(registry, ctx);
    closeWhenDone(response, {
      close: () => {
        closed.push('transport');
        return serverSide.close();
      },
    }, {
      close: () => {
        closed.push('server');
        return server.close();
      },
    });
    await server.connect(serverSide);
    client = new Client({ name: 'test-client', version: '0.0.0' });
    await client.connect(clientSide);
  });

  when('the client lists the tools', async () => {
    listed = (await client?.listTools())?.tools ?? [];
  });

  when(/^the client calls "(.*)" with (.*)$/, async (name: string, json: string) => {
    called = (await client?.callTool({ name, arguments: JSON.parse(json) as Record<string, unknown> })) as CallResult;
  });

  when('the response is closed', () => {
    response.emit('close');
  });

  then(/^the server capabilities should be exactly (.*)$/, (json: string) => {
    expect(client?.getServerCapabilities()).toEqual(JSON.parse(json));
  });

  then("the listed tools should equal the registry's list for the context", () => {
    const expected = registry.listTools(ctx).map((t) => ({ name: t.name, inputSchema: t.inputSchema, outputSchema: t.outputSchema }));
    expect(listed.map((t) => ({ name: t.name, inputSchema: t.inputSchema, outputSchema: t.outputSchema }))).toEqual(expected);
    expect(listed.map((t) => t.annotations)).toEqual(registry.listTools(ctx).map((t) => expect.objectContaining(t.annotations) as unknown));
  });

  then(/^the listed tool names should be "(.*)"$/, (names: string) => {
    expect(listed.map((t) => t.name).sort().join(',')).toBe(names);
  });

  then(/^the call should succeed with structuredContent (.*)$/, (json: string) => {
    expect(called.isError).not.toBe(true);
    expect(called.structuredContent).toEqual(JSON.parse(json));
  });

  then('the call should have one text part equal to that JSON', () => {
    expect(called.content).toHaveLength(1);
    expect(called.content[0]?.type).toBe('text');
    expect(called.content[0]?.text).toBe(JSON.stringify(called.structuredContent));
  });

  const errorBody = (): { code: string; message: string; details?: unknown } =>
    JSON.parse(called.content[0]?.text ?? '{}') as { code: string; message: string; details?: unknown };

  then(/^the call should be an error "(.*)" with a message$/, (code: string) => {
    expect(called.isError).toBe(true);
    expect(errorBody().code).toBe(code);
    expect(errorBody().message.length).toBeGreaterThan(0);
  });

  then('its details should list at least one issue', () => {
    const details = errorBody().details;
    expect(Array.isArray(details) ? details.length : 0).toBeGreaterThan(0);
  });

  then('the server and the transport should be closed', () => {
    expect(closed.sort()).toEqual(['server', 'transport']);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'mcp.server.service.feature'))], [steps]);
