import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { z } from 'zod';
import { featurePath } from '@test/support/test-app';
import { createMcpRegistry, type ListedTool, type McpRegistry, type TokenPermission } from '../index';
import { filesImportingAFeature } from './mcp.architecture';
import { capturingLogger, makeContext, makeTool, READ_ANNOTATIONS, WRITE_ANNOTATIONS } from './mcp.test-support';
import type { Requires, ToolAnnotations } from '../index';

const ANNOTATIONS: Record<string, ToolAnnotations> = {
  readOnlyHint: READ_ANNOTATIONS,
  'no hints': { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  writeHints: WRITE_ANNOTATIONS,
};

const steps: StepDefinitions = ({ given, when, then }) => {
  let registry: McpRegistry;
  let failure: Error | undefined;
  let listed: ListedTool[];

  beforeEach(() => {
    registry = createMcpRegistry({ resolvePrincipal: () => Promise.resolve(null), logger: capturingLogger().logger });
    failure = undefined;
    listed = [];
  });

  const attempt = (register: () => void): void => {
    try {
      register();
    } catch (error: unknown) {
      failure = error instanceof Error ? error : new Error(String(error));
    }
  };

  given(/^a registered tool "(.*)" that requires "(read|upload|edit|admin)"$/, (name: string, requires: Requires) => {
    registry.register({ tools: [makeTool(name, requires)] });
  });

  given(/^a registered tool "(.*)" with a coerced number and a transformed text field$/, (name: string) => {
    registry.register({
      tools: [
        makeTool(name, 'read', {
          inputSchema: z.object({ limit: z.coerce.number().optional(), gloss: z.string().transform((v) => (v === '' ? null : v)).optional() }),
          outputSchema: z.object({ ok: z.boolean() }),
        }),
      ],
    });
  });

  given(/^a registered tool "(.*)" taking a discriminated union$/, (name: string) => {
    registry.register({
      tools: [
        makeTool(name, 'read', {
          inputSchema: z.discriminatedUnion('type', [
            z.object({ type: z.literal('a'), x: z.string() }),
            z.object({ type: z.literal('b'), y: z.number() }),
          ]),
        }),
      ],
    });
  });

  when(
    /^I register a tool named "(.*)" that requires "(read|upload|edit|admin)" with (readOnlyHint|no hints)$/,
    (name: string, requires: Requires, hints: string) => {
      attempt(() => {
        registry.register({ tools: [makeTool(name, requires, { annotations: ANNOTATIONS[hints] ?? WRITE_ANNOTATIONS })] });
      });
    },
  );

  when('I register a tool with a 65 character name', () => {
    attempt(() => {
      registry.register({ tools: [makeTool(`a${'b'.repeat(64)}`, 'read')] });
    });
  });

  when(/^I register one module with two tools named "(.*)"$/, (name: string) => {
    attempt(() => {
      registry.register({ tools: [makeTool(name, 'read'), makeTool(name, 'read')] });
    });
  });

  when('I register a tool whose input schema holds a Date', () => {
    attempt(() => {
      registry.register({ tools: [makeTool('library_odd', 'read', { inputSchema: z.object({ when: z.date() }) })] });
    });
  });

  when('I register a tool whose input schema is a string', () => {
    attempt(() => {
      registry.register({ tools: [makeTool('library_str', 'read', { inputSchema: z.string() })] });
    });
  });

  when(/^I list the tools as an? "(upload|edit)" token owned by an? "(admin|user|contributor)"$/, (permission: TokenPermission, role: 'admin' | 'user' | 'contributor') => {
    listed = registry.listTools(makeContext(permission, role));
  });

  then(/^registration should fail mentioning "(.*)"$/, (text: string) => {
    expect(failure?.message).toContain(text);
  });

  then(/^the registry should hold (\d+) tools?$/, (count: string) => {
    expect(registry.tools()).toHaveLength(Number(count));
  });

  const listedTool = (name: string): ListedTool => {
    const tool = listed.find((entry) => entry.name === name);
    if (!tool) throw new Error(`tool ${name} is not listed`);
    return tool;
  };

  then(/^the tool "(.*)" should describe the properties "(.*)" and "(.*)"$/, (name: string, a: string, b: string) => {
    const properties = listedTool(name).inputSchema['properties'] as Record<string, unknown>;
    expect(Object.keys(properties).sort()).toEqual([a, b].sort());
  });

  then(/^the tool "(.*)" should have an object input schema$/, (name: string) => {
    expect(listedTool(name).inputSchema['type']).toBe('object');
  });

  then(/^the tool "(.*)" should have an object output schema$/, (name: string) => {
    expect(listedTool(name).outputSchema['type']).toBe('object');
  });

  then(/^the listed tools should be (.*)$/, (names: string) => {
    expect(listed.map((tool) => tool.name)).toEqual(names.split(',').map((n) => n.trim().replace(/"/g, '')));
  });

  then(/^the tool "(.*)" should be described with title "(.*)" and readOnlyHint (true|false)$/, (name: string, title: string, hint: string) => {
    const tool = listedTool(name);
    expect(tool.title).toBe(title);
    expect(tool.annotations.readOnlyHint).toBe(hint === 'true');
    expect(tool.description).toBeTruthy();
  });

  then(/^no source file under "(.*)" should import another feature$/, (dir: string) => {
    expect(filesImportingAFeature(dir)).toEqual([]);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'mcp.registry.service.feature'))], [steps]);
