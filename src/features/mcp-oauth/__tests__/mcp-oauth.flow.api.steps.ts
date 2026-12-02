import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import request from 'supertest';
import { hashToken } from '@/features/mcp-tokens';
import { MOCK_USER_HEADER, MOCK_USER_IDS, MOCK_USERS } from '@/features/users';
import { featurePath } from '@test/support/test-app';
import { oauthApiSteps, type OAuthWorld } from './mcp-oauth.api.support';

const MCP_ACCEPT = 'application/json, text/event-stream';

const flowSteps =
  (world: OAuthWorld): StepDefinitions =>
  ({ when, then }) => {
    const mcp = async (method: string, bearer: string | undefined): Promise<void> => {
      let req = request(world.ctx().app).post('/api/mcp').set('Accept', MCP_ACCEPT);
      if (bearer !== undefined) req = req.set('Authorization', `Bearer ${bearer}`);
      world.setResponse(await req.send({ jsonrpc: '2.0', id: 1, method }));
    };

    when(/^Claude calls MCP "(.*)" without a token$/, (method: string) => mcp(method, undefined));
    when(/^Claude calls MCP "(.*)" with its access token$/, (method: string) => mcp(method, world.tokens().access));
    when(/^Claude calls MCP "(.*)" with its previous access token$/, (method: string) => mcp(method, world.previousAccess()));
    when(/^Claude calls MCP "(.*)" with the MCP token$/, (method: string) => mcp(method, world.mcpToken()));

    when(/^Claude calls "(.*)" with (its access token|the MCP token)$/, async (url: string, which: string) => {
      const bearer = which === 'its access token' ? world.tokens().access : world.mcpToken();
      world.setResponse(await request(world.ctx().app).get(url).set('Authorization', `Bearer ${bearer}`));
    });

    const toolNames = (): string[] => {
      const body = world.last().body as { result?: { tools?: { name: string }[] } };
      return (body.result?.tools ?? []).map((tool) => tool.name);
    };

    then(/^the listed tools should include "(.*)" and "(.*)"$/, (a: string, b: string) => {
      expect(toolNames()).toEqual(expect.arrayContaining([a, b]));
    });

    then(/^the listed tools should include "(.*)" but not "(.*)"$/, (a: string, b: string) => {
      expect(toolNames()).toContain(a);
      expect(toolNames()).not.toContain(b);
    });

    when('the editor deletes the MCP token in the CMS', async () => {
      const token = await world.ctx().repositories.mcpTokens.findByHash(hashToken(world.mcpToken()));
      world.setResponse(
        await request(world.ctx().app).delete(`/api/mcp-tokens/${token?.id ?? 'none'}`).set(MOCK_USER_HEADER, MOCK_USERS.editor),
      );
    });

    when("the token's owner is removed from the allowlist", async () => {
      const token = await world.ctx().repositories.mcpTokens.findByHash(hashToken(world.mcpToken()));
      await world.ctx().repositories.users.deactivate(token?.ownerEmail ?? '', { at: new Date(), by: MOCK_USER_IDS.admin });
    });
  };

autoBindSteps([loadFeature(featurePath(__dirname, 'mcp-oauth.flow.api.feature'))], [oauthApiSteps(flowSteps)]);
