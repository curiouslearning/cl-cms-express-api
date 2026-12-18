import { TEST_TOKEN_END } from '@test/support/mcp-token-fixture';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import type { Role } from '@/shared/auth/auth';
import { createTokenPrincipalResolver, createTokenVerifier, type TokenPrincipal } from '../mcp-tokens.principal';
import { createMockMcpTokensRepository } from '../mcp-tokens.repository.mock';
import { hashToken } from '../mcp-tokens.service';
import type { TokenPermission } from '../mcp-tokens.types';

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let allowlist: Map<string, Role>;
  let repository: ReturnType<typeof createMockMcpTokensRepository>;
  let delegated: Map<string, string>;

  const findAllowlisted = (email: string) =>
    Promise.resolve(
      allowlist.has(email) ? { id: `id-${email}`, email, role: allowlist.get(email) as Role, createdAt: new Date('2025-01-01T00:00:00Z') } : undefined,
    );
  const headers = (raw: string) => ({ get: (name: string) => (name.toLowerCase() === 'authorization' ? `Bearer ${raw}` : undefined) });
  const resolveWith = (withPort: boolean, raw: string): Promise<TokenPrincipal | null> =>
    createTokenPrincipalResolver({
      repository,
      findAllowlisted,
      ...(withPort ? { delegated: { prefix: 'crmcpat_', tokenIdOf: (value: string) => Promise.resolve(delegated.get(value)) } } : {}),
    })(headers(raw));
  const verifier = () => createTokenVerifier({ repository, findAllowlisted });

  given(/^the allowlist has (.*)$/, (list: string) => {
    allowlist = new Map([...list.matchAll(/"([^"]+)" as "([^"]+)"/g)].map((m): [string, Role] => [m[1] ?? '', m[2] as Role]));
    repository = createMockMcpTokensRepository([]);
    delegated = new Map();
  });

  and(/^"(.*)" owns the "(upload|edit)" token "(.*)" with the raw value "(.*)"$/, async (owner: string, permission: string, id: string, raw: string) => {
    await repository.insert({
      id,
      ownerEmail: owner,
      name: id,
      permission: permission as TokenPermission,
      tokenHash: hashToken(raw),
      last4: raw.slice(-4),
      createdAt: new Date('2026-01-01T00:00:00Z'),
      expiresAt: TEST_TOKEN_END,
    });
  });

  and(/^the delegated token "(.*)" stands for "(.*)" and "(.*)" stands for "(.*)"$/, (a: string, idA: string, b: string, idB: string) => {
    delegated.set(a, idA);
    delegated.set(b, idB);
  });

  when(/^the token "(.*)" is deleted$/, async (id: string) => {
    await repository.deleteById(id);
  });

  and(/^"(.*)" is removed from the allowlist$/, (email: string) => {
    allowlist.delete(email);
  });

  then(
    /^the delegated resolver should (?:still )?resolve "(.*)" to the token "(.*)" with permission "(.*)" and role "(.*)"$/,
    async (raw: string, id: string, permission: string, role: string) => {
      // These owners are a user and a contributor, so the owner's own role (Git Issue #113) equals the capped one.
      expect(await resolveWith(true, raw)).toEqual({ tokenId: id, permission, user: expect.objectContaining({ role, credential: 'bearer' }) as unknown, ownerRole: role });
    },
  );

  then(/^the delegated resolver should resolve "(.*)" to nothing$/, async (raw: string) => {
    expect(await resolveWith(true, raw)).toBeNull();
  });

  then(/^the plain resolver should resolve "(.*)" to nothing$/, async (raw: string) => {
    expect(await resolveWith(false, raw)).toBeNull();
  });

  and(/^the plain resolver should resolve "(.*)" to the token "(.*)"$/, async (raw: string, id: string) => {
    expect((await resolveWith(false, raw))?.tokenId).toBe(id);
  });

  then(/^verifying "(.*)" should give the token "(.*)"$/, async (raw: string, id: string) => {
    expect(await verifier().verifyRaw(raw)).toEqual({ tokenId: id });
  });

  then(/^verifying "(.*)" should give nothing$/, async (raw: string) => {
    expect(await verifier().verifyRaw(raw)).toBeNull();
  });

  then(/^the token "(.*)" should (not )?be active$/, async (id: string, not: string | undefined) => {
    expect(await verifier().isActive(id)).toBe(not === undefined);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'mcp-tokens.delegated.service.feature'))], [steps]);
