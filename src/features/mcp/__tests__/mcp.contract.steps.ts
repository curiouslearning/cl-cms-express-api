import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { createTestContext, featurePath } from '@test/support/test-app';
import type { RegisteredTool, Requires } from '../index';
import { annotationsLine, contractProblems, readCatalogue, readMcpFeatures } from './mcp.contract';
import { makeTool } from './mcp.test-support';

const steps: StepDefinitions = ({ given, when, then }) => {
  let tools: RegisteredTool[];
  let catalogue: string;
  let features: string[];
  let problems: string[];

  beforeEach(() => {
    tools = [];
    catalogue = '';
    features = [];
    problems = [];
  });

  const READ = 'readOnly=true, destructive=false, idempotent=true';

  given('the app is built with its real tool modules', () => {
    const ctx = createTestContext();
    tools = [...ctx.mcp.tools()];
    ctx.dispose();
  });
  given('no fixture tools', () => undefined);
  given(/^a fixture tool "(.*)" that requires "(read|upload|edit)"$/, (name: string, requires: Requires) => {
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

  then('there should be no problems', () => {
    expect(problems).toEqual([]);
  });
  then(/^the problems should include "(.*)"$/, (text: string) => {
    expect(problems.some((p) => p.includes(text))).toBe(true);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'mcp.contract.feature'))], [steps]);
