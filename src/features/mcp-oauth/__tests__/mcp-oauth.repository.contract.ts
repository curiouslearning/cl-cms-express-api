import type { StepDefinitions } from 'jest-cucumber';
import type { McpOAuthCodeRecord, McpOAuthGrantRecord, McpOAuthRepository } from '../mcp-oauth.repository';

export type McpOAuthRepositoryFactory = () => Promise<McpOAuthRepository>;

const AT = new Date('2026-11-13T10:00:00.000Z');
const list = (text: string): string[] => text.split(',').map((item) => item.trim());

const grant = (id: string, access: string, refresh: string, refreshExpiresAt = new Date('2026-12-13T10:00:00.000Z'), clientId = 'c-1'): McpOAuthGrantRecord => ({
  id,
  clientId,
  mcpTokenId: 't-1',
  accessTokenHash: access,
  accessExpiresAt: new Date('2026-11-13T11:00:00.000Z'),
  refreshTokenHash: refresh,
  refreshExpiresAt,
  resource: 'https://cms.example.org/api/mcp',
  scope: 'mcp',
  createdAt: AT,
  updatedAt: AT,
});

/** The contract every McpOAuthRepository implementation must pass (mcp-oauth.repository.feature). */
export const mcpOAuthRepositoryContract =
  (factory: McpOAuthRepositoryFactory): StepDefinitions =>
  ({ given, when, then, and }) => {
    let repo: McpOAuthRepository;
    let taken: McpOAuthCodeRecord | undefined;
    let rotated: McpOAuthGrantRecord | undefined;
    let purged = 0;
    let pruned = 0;

    given('an MCP OAuth repository seeded with the fixtures', async () => {
      repo = await factory();
      taken = undefined;
      rotated = undefined;
    });

    when(/^I register the client "(.*)" named "(.*)" with the redirect URIs "(.*)"$/, async (id: string, name: string, uris: string) => {
      const row = { id, clientName: name, redirectUris: list(uris), createdAt: AT, firstGrantedAt: null };
      expect(await repo.insertClient(row)).toEqual(row);
    });

    when(/^I register the client "(.*)" without a name$/, async (id: string) => {
      await repo.insertClient({ id, clientName: null, redirectUris: ['http://localhost/cb'], createdAt: AT, firstGrantedAt: null });
    });

    then(/^the client "(.*)" should be named "(.*)" with the redirect URIs "(.*)"$/, async (id: string, name: string, uris: string) => {
      expect(await repo.findClient(id)).toEqual({ id, clientName: name, redirectUris: list(uris), createdAt: AT, firstGrantedAt: null });
    });

    and(/^the client "(.*)" should not exist$/, async (id: string) => {
      expect(await repo.findClient(id)).toBeUndefined();
    });

    then(/^the client "(.*)" should have no name$/, async (id: string) => {
      expect((await repo.findClient(id))?.clientName).toBeNull();
    });

    given(/^the code "(.*)" for the client "(.*)" and the MCP token "(.*)" expiring at "(.*)"$/, async (hash: string, clientId: string, tokenId: string, at: string) => {
      await repo.insertCode({
        codeHash: hash,
        clientId,
        mcpTokenId: tokenId,
        redirectUri: 'https://claude.ai/api/mcp/auth_callback',
        codeChallenge: 'challenge',
        resource: 'https://cms.example.org/api/mcp',
        scope: 'mcp',
        expiresAt: new Date(at),
        createdAt: AT,
      });
    });

    when(/^I take the code "(.*)"$/, async (hash: string) => {
      taken = await repo.takeCode(hash);
    });

    then(/^the taken code should be for the client "(.*)" and the MCP token "(.*)" expiring at "(.*)"$/, (clientId: string, tokenId: string, at: string) => {
      expect(taken).toMatchObject({ clientId, mcpTokenId: tokenId, redirectUri: 'https://claude.ai/api/mcp/auth_callback', codeChallenge: 'challenge' });
      expect(taken?.expiresAt.toISOString()).toBe(at);
    });

    then('nothing should have been taken', () => {
      expect(taken).toBeUndefined();
    });

    given(/^the grant "(.*)" with access hash "(.*)" and refresh hash "([^"]*)"$/, async (id: string, access: string, refresh: string) => {
      const row = grant(id, access, refresh);
      expect(await repo.insertGrant(row)).toEqual(row);
    });

    and(/^the grant "(.*)" with access hash "(.*)" and refresh hash "(.*)" whose refresh expires at "(.*)"$/, async (id: string, access: string, refresh: string, at: string) => {
      await repo.insertGrant(grant(id, access, refresh, new Date(at)));
    });

    then(/^the access hash "(.*)" should find the grant "(.*)"$/, async (hash: string, id: string) => {
      expect((await repo.findGrantByAccessHash(hash))?.id).toBe(id);
    });

    then(/^the refresh hash "(.*)" should find the grant "(.*)"$/, async (hash: string, id: string) => {
      expect((await repo.findGrantByRefreshHash(hash))?.id).toBe(id);
    });

    then(/^the access hash "(.*)" should find no grant$/, async (hash: string) => {
      expect(await repo.findGrantByAccessHash(hash)).toBeUndefined();
    });

    then(/^the refresh hash "(.*)" should find no grant$/, async (hash: string) => {
      expect(await repo.findGrantByRefreshHash(hash)).toBeUndefined();
    });

    when(/^I rotate the refresh hash "(.*)" to access hash "(.*)" and refresh hash "(.*)" at "(.*)"$/, async (old: string, access: string, refresh: string, at: string) => {
      rotated = await repo.rotateGrant(old, {
        accessTokenHash: access,
        accessExpiresAt: new Date('2026-11-13T12:00:00.000Z'),
        refreshTokenHash: refresh,
        refreshExpiresAt: new Date('2026-12-13T11:00:00.000Z'),
        updatedAt: new Date(at),
      });
    });

    then(/^the rotation should return the grant "(.*)" updated at "(.*)"$/, (id: string, at: string) => {
      expect(rotated?.id).toBe(id);
      expect(rotated?.updatedAt.toISOString()).toBe(at);
      expect(rotated?.createdAt.toISOString()).toBe(AT.toISOString());
    });

    then('the rotation should return nothing', () => {
      expect(rotated).toBeUndefined();
    });

    then(/^deleting the grant "(.*)" should answer (true|false)$/, async (id: string, answer: string) => {
      expect(await repo.deleteGrant(id)).toBe(answer === 'true');
    });

    given(/^the client "(.*)" registered at "(.*)"$/, async (id: string, at: string) => {
      await repo.insertClient({ id, clientName: null, redirectUris: ['http://localhost/cb'], createdAt: new Date(at), firstGrantedAt: null });
    });

    and(/^the client "(.*)" got its first grant at "(.*)"$/, async (id: string, at: string) => {
      await repo.markGranted(id, new Date(at));
    });

    then(/^the client "(.*)" should never have been granted$/, async (id: string) => {
      expect((await repo.findClient(id))?.firstGrantedAt).toBeNull();
    });

    then(/^the client "(.*)" should have been first granted at "(.*)"$/, async (id: string, at: string) => {
      expect((await repo.findClient(id))?.firstGrantedAt?.toISOString()).toBe(at);
    });

    and(/^the grant "(.*)" of the client "(.*)"$/, async (id: string, clientId: string) => {
      await repo.insertGrant(grant(id, `a-${id}`, `r-${id}`, undefined, clientId));
    });

    when(/^I prune the clients registered before "(.*)"$/, async (at: string) => {
      pruned = await repo.pruneClients(new Date(at));
    });

    then(/^(\d+) clients? should have been pruned$/, (count: string) => {
      expect(pruned).toBe(Number(count));
    });

    and(/^the clients "(.*)" should exist$/, async (ids: string) => {
      for (const id of list(ids)) expect((await repo.findClient(id))?.id).toBe(id);
    });

    when(/^I purge what expired by "(.*)"$/, async (at: string) => {
      purged = await repo.purgeExpired(new Date(at));
    });

    then(/^(\d+) rows should have been purged$/, (count: string) => {
      expect(purged).toBe(Number(count));
    });
  };
