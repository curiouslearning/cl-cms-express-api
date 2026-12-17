import { defineFeature, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMcpRegistry, type PrincipalResolver, type ToolContext } from '../index';
import { capturingLogger } from './mcp.test-support';

const feature = loadFeature(featurePath(__dirname, 'mcp.authenticate.service.feature'));

defineFeature(feature, (test) => {
  let resolvePrincipal: PrincipalResolver;
  let ctx: ToolContext | null;

  const authenticate = async (publicBase: string) => {
    const registry = createMcpRegistry({ resolvePrincipal, logger: capturingLogger().logger });
    ctx = await registry.authenticate({ get: () => 'Bearer crmcp_x' }, { publicBase });
  };

  test("A principal becomes a context carrying the public base, the lowercased owner key and the owner's role", ({ given, when, then, and }) => {
    given(/^a resolver that answers an "(upload|edit)" token "(.*)" owned by "(.*)"$/, (permission: 'upload' | 'edit', tokenId: string, email: string) => {
      resolvePrincipal = () =>
        Promise.resolve({ tokenId, permission, user: { id: 'c2000000-0000-4000-8000-000000000001', email, role: 'user', credential: 'bearer' }, ownerRole: 'admin' });
    });
    when(/^I authenticate with the public base "(.*)"$/, authenticate);
    then(
      /^the context should have token id "(.*)", permission "(.*)", publicBase "(.*)" and owner key "(.*)"$/,
      (tokenId: string, permission: string, publicBase: string, ownerKey: string) => {
        expect(ctx).toMatchObject({ tokenId, permission, publicBase, ownerKey, role: 'user' });
      },
    );
    and(/^the context should have the capped role "(.*)" and the owner role "(.*)"$/, (role: string, ownerRole: string) => {
      expect(ctx).toMatchObject({ role, ownerRole });
    });
  });

  test('A resolver that answers nothing refuses the request', ({ given, when, then }) => {
    given('a resolver that answers nothing', () => {
      resolvePrincipal = () => Promise.resolve(null);
    });
    when(/^I authenticate with the public base "(.*)"$/, authenticate);
    then('there should be no context', () => {
      expect(ctx).toBeNull();
    });
  });
});
