import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { createTestContext, featurePath } from '@test/support/test-app';
import type { RegisteredTool, Requires } from '../index';
import { annotationsLine, codeBlocks, contractProblems, readCatalogue, readMcpFeatures, sectionOf } from './mcp.contract';
import { makeTool } from './mcp.test-support';

const steps: StepDefinitions = ({ given, when, then }) => {
  let tools: RegisteredTool[];
  /** The names registered with REVIEWERS_ENABLED off. */
  let withoutReviewers: string[];
  let catalogue: string;
  let features: string[];
  let problems: string[];

  beforeEach(() => {
    tools = [];
    withoutReviewers = [];
    catalogue = '';
    features = [];
    problems = [];
  });

  const READ = 'readOnly=true, destructive=false, idempotent=true';

  given('the app is built with its real tool modules', async () => {
    const ctx = createTestContext();
    tools = [...ctx.mcp.tools()];
    await ctx.dispose();
  });
  given('it is built again with the review flow switched off', async () => {
    const ctx = createTestContext({ reviewersEnabled: false });
    withoutReviewers = ctx.mcp.tools().map((tool) => tool.name);
    await ctx.dispose();
  });
  then(/^only the tools "(.*)" should be missing$/, (names: string) => {
    const missing = tools.map((tool) => tool.name).filter((name) => !withoutReviewers.includes(name));
    expect(missing.sort().join(',')).toBe(names);
    expect(withoutReviewers).toHaveLength(tools.length - missing.length);
  });
  then('the catalogue should give both numbers of tools', () => {
    const section = sectionOf(readCatalogue(), 'Tools') ?? '';
    expect(section).toContain(`There are ${String(tools.length)} tools`);
    expect(section).toContain(`${String(withoutReviewers.length)} tools while \`REVIEWERS_ENABLED\` is off`);
  });
  given('no fixture tools', () => undefined);
  given(/^a fixture tool "(.*)" that requires "(read|upload|edit|admin)"$/, (name: string, requires: Requires) => {
    tools.push(makeTool(name, requires));
  });
  given('a fixture catalogue without it', () => {
    catalogue = '# Tools\n';
  });
  given(/^a fixture catalogue entry for "(.*)" that requires "(.*)" with matching annotations$/, (name: string, requires: string) => {
    const tool = tools.find((t) => t.name === name);
    catalogue += `### \`${name}\`\n\n- **Requires**: \`${requires}\`\n- **Annotations**: ${tool ? annotationsLine(tool) : READ}\n\n`;
  });
  given(/^a fixture catalogue entry for "(.*)" that requires "(.*)" with the annotations of a read tool$/, (name: string, requires: string) => {
    catalogue += `### \`${name}\`\n\n- **Requires**: \`${requires}\`\n- **Annotations**: ${READ}\n\n`;
  });
  given(/^a fixture scenario tagged "(.*)"$/, (tag: string) => {
    features.push(`Feature: x\n\n  ${tag}\n  Scenario: y\n    Given z\n`);
  });

  when('the catalogue and the tagged scenarios are checked', () => {
    problems = contractProblems(tools, readCatalogue(), readMcpFeatures());
  });
  when('the fixture is checked', () => {
    problems = contractProblems(tools, catalogue, features);
  });

  then(/^the catalogue should have the headings "(.*)" and "(.*)"$/, (first: string, second: string) => {
    const doc = readCatalogue();
    expect(sectionOf(doc, first)).toBeDefined();
    expect(sectionOf(doc, second)).toBeDefined();
  });
  const snippetNames = (marker: string, endpoint: string, token: string): void => {
    const blocks = codeBlocks(sectionOf(readCatalogue(), 'Connect a client') ?? '');
    const block = blocks.find((b) => b.includes(marker));
    expect(block).toBeDefined();
    expect(block).toContain(endpoint);
    expect(block).toContain(token);
  };
  then(/^its Claude Code snippet should name "(.*)" and "(.*)"$/, (endpoint: string, token: string) => {
    snippetNames('claude mcp add', endpoint, token);
  });
  then(/^its Claude Desktop snippet should name "(.*)" and "(.*)"$/, (endpoint: string, token: string) => {
    snippetNames('mcpServers', endpoint, token);
  });
  then(/^the section "(.*)" should have a snippet naming "(.*)", "(.*)", "(.*)" and "(.*)"$/, (heading: string, ...names: string[]) => {
    const blocks = codeBlocks(sectionOf(readCatalogue(), heading) ?? '');
    expect(blocks.filter((block) => names.every((name) => block.includes(name)))).toHaveLength(1);
  });
  /**
   * Security review (CLT-159, T005): with `-F`, curl reads a value that starts with `<` from a local file and attaches
   * one that starts with `@`, so a copied snippet sends its text with `--form-string` and only its files with `-F`.
   */
  then(/^the section "(.*)" should send its text fields with --form-string and only files with -F$/, (heading: string) => {
    const blocks = codeBlocks(sectionOf(readCatalogue(), heading) ?? '').filter((block) => block.includes('curl'));
    expect(blocks.length).toBeGreaterThan(0);
    for (const block of blocks) {
      const sent = [...block.matchAll(/(?:^|\s)-F\s+"?([^\s"]+)/g)].map((match) => match[1] ?? '');
      expect(sent.filter((field) => !/^[A-Za-z]+=@/.test(field))).toEqual([]);
      expect(block).toContain('--form-string');
    }
  });
  /** The names of the tools (real or fixture) that contain any of the comma-separated words, sorted and joined. */
  then(/^the registered tool names containing any of "(.*)" should be "(.*)"$/, (words: string, expected: string) => {
    const parts = words.split(',');
    const found = tools.map((tool) => tool.name).filter((name) => parts.some((part) => name.includes(part)));
    expect(found.sort().join(',')).toBe(expected);
  });
  /**
   * The write tools (`upload`, `edit` or `admin`) whose names start with any of the comma-separated prefixes, sorted and joined:
   * in Manifest v2 a Publish is `POST /api/revisions`, so a write tool of the revisions or publishing features would
   * publish whatever its name says (QA, CLT-159 T007). Their read tools pass.
   */
  then(/^the registered write tools whose names start with any of "(.*)" should be "(.*)"$/, (prefixes: string, expected: string) => {
    const parts = prefixes.split(',');
    const found = tools.filter((tool) => tool.requires !== 'read' && parts.some((part) => tool.name.startsWith(part))).map((tool) => tool.name);
    expect(found.sort().join(',')).toBe(expected);
  });
  /** Git Issue #113: the tools at one `requires` level, sorted and joined (the admin tools are a closed list). */
  then(/^the registered tools that require "(read|upload|edit|admin)" and whose names start with any of "(.*)" should be "(.*)"$/, (level: string, prefixes: string, expected: string) => {
    const parts = prefixes.split(',');
    const found = tools.filter((tool) => tool.requires === level && parts.some((part) => tool.name.startsWith(part))).map((tool) => tool.name);
    expect(found.sort().join(',')).toBe(expected);
  });
  then('there should be no problems', () => {
    expect(problems).toEqual([]);
  });
  then(/^the problems should include "(.*)"$/, (text: string) => {
    expect(problems.some((p) => p.includes(text))).toBe(true);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'mcp.contract.feature'))], [steps]);
