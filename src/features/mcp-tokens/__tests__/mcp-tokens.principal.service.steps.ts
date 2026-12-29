import { defineFeature, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import type { Role } from '@/shared/auth/auth';
import { createTokenPrincipalResolver, createTokenVerifier, type TokenPrincipal, type TokenPrincipalDeps } from '../mcp-tokens.principal';
import { createMockMcpTokensRepository } from '../mcp-tokens.repository.mock';
import { hashToken } from '../mcp-tokens.service';
import type { TokenPermission } from '../mcp-tokens.types';

const feature = loadFeature(featurePath(__dirname, 'mcp-tokens.principal.service.feature'));

defineFeature(feature, (test) => {
  let allowlist: Map<string, Role>;
  /** When each owner's current allowlist entry was added (default 2025-01-01, before every token). */
  let entryAddedAt: Map<string, Date>;
  let repository: ReturnType<typeof createMockMcpTokensRepository>;
  let raw = '';
  let tokenId = '';
  let ownerEmail = '';
  let principal: TokenPrincipal | null;
  /** Every token is created at 2026-01-01; the clock reads a month later unless a scenario moves it (spec 070). */
  let clock = new Date('2026-02-01T00:00:00Z');

  const deps = (): Omit<TokenPrincipalDeps, 'delegated'> => ({
    repository,
    findAllowlisted: (email) =>
      Promise.resolve(
        allowlist.has(email)
          ? { id: `id-${email}`, email, role: allowlist.get(email) as Role, createdAt: entryAddedAt.get(email) ?? new Date('2025-01-01T00:00:00Z') }
          : undefined,
      ),
    now: () => clock,
  });

  const resolve = async (authorization?: string) => {
    const resolver = createTokenPrincipalResolver(deps());
    principal = await resolver({ get: (name) => (name.toLowerCase() === 'authorization' ? authorization : undefined) });
  };

  const background = ({ given }: { given: (m: RegExp, f: (...a: string[]) => void) => void }) => {
    given(/^the allowlist has (.*)$/, (list: string) => {
      entryAddedAt = new Map();
      clock = new Date('2026-02-01T00:00:00Z');
      allowlist = new Map([...list.matchAll(/"([^"]+)" as "([^"]+)"/g)].map((m): [string, Role] => [m[1] ?? '', m[2] as Role]));
      repository = createMockMcpTokensRepository([]);
    });
  };

  const owns = ({ given }: { given: (m: RegExp, f: (...a: string[]) => void | Promise<void>) => void }) => {
    given(/^"(.*)" owns an? "(upload|edit)" token(?: ending at "(.*)")?$/, async (owner: string, permission: string, end?: string) => {
      raw = 'crmcp_0123456789abcdef0123456789abcdef';
      tokenId = `tok-${owner}-${permission}`;
      ownerEmail = owner;
      await repository.insert({
        id: tokenId,
        ownerEmail: owner,
        name: 'test',
        permission: permission as TokenPermission,
        tokenHash: hashToken(raw),
        last4: raw.slice(-4),
        createdAt: new Date('2026-01-01T00:00:00Z'),
        expiresAt: end ? new Date(end) : null,
      });
    });
  };

  test('A valid token gives its id, permission and a role capped by both the token and its owner', (steps) => {
    background(steps);
    owns(steps);
    steps.when(/^the principal is resolved from that token as a Bearer header$/, () => resolve(`Bearer ${raw}`));
    steps.then(/^the principal should have that token's id, permission "(.*)", role "(.*)" and owner role "(.*)"$/, (permission: string, role: string, ownerRole: string) => {
      expect(principal).toEqual({
        tokenId,
        permission,
        user: expect.objectContaining({ id: `id-${ownerEmail}`, email: ownerEmail, role, credential: 'bearer' }) as unknown,
        ownerRole,
      });
    });
  });

  test('Anything that is not a valid token of an allowlisted owner resolves to nothing', (steps) => {
    background(steps);
    owns(steps);
    steps.when(/^the principal is resolved from (.*)$/, (header: string) => {
      const headers: Record<string, string | undefined> = {
        'no Authorization header': undefined,
        'a Basic header': 'Basic YTpi',
        'a Bearer header without prefix': 'Bearer abcdef',
        'a Bearer header for an unknown crmcp_ token': 'Bearer crmcp_unknown',
      };
      return resolve(headers[header]);
    });
    steps.then('there should be no principal', () => {
      expect(principal).toBeNull();
    });
  });

  test('An owner who is off the allowlist resolves to nothing', (steps) => {
    background(steps);
    owns(steps);
    steps.when(/^the principal is resolved from that token as a Bearer header$/, () => resolve(`Bearer ${raw}`));
    steps.then('there should be no principal', () => {
      expect(principal).toBeNull();
    });
  });

  test("A token created before its owner's current allowlist entry resolves to nothing (CLT-185)", (steps) => {
    background(steps);
    owns(steps);
    steps.and(/^the allowlist entry of "(.*)" was added after that token$/, (email: string) => {
      // The token was created at 2026-01-01; a re-add resets the entry's createdAt.
      entryAddedAt.set(email, new Date('2026-02-01T00:00:00Z'));
    });
    steps.when(/^the principal is resolved from that token as a Bearer header$/, () => resolve(`Bearer ${raw}`));
    steps.then('there should be no principal', () => {
      expect(principal).toBeNull();
    });
  });

  type Steps = Parameters<Parameters<typeof test>[1]>[0];
  const clockReads = (steps: Steps): void => {
    steps.when(/^the clock reads "(.*)"$/, (at: string) => {
      clock = new Date(at);
    });
  };
  const resolvesFromBearer = (steps: Steps): void => {
    steps.and(/^the principal is resolved from that token as a Bearer header$/, () => resolve(`Bearer ${raw}`));
  };
  const hasPrincipal = (steps: Steps): void => {
    steps.then(/^the principal should have that token's id, permission "(.*)" and role "(.*)"$/, (permission: string, role: string) => {
      expect(principal).toMatchObject({ tokenId, permission, user: { role } });
    });
  };
  const noPrincipal = (steps: Steps): void => {
    steps.then('there should be no principal', () => {
      expect(principal).toBeNull();
    });
  };
  const verifierReports = (steps: Steps): void => {
    steps.and(/^the connector verifier should report that token (active|inactive)$/, async (state: string) => {
      expect(await createTokenVerifier(deps()).isActive(tokenId)).toBe(state === 'active');
    });
  };

  test('A token resolves until its stored end, and not from then on (spec 070)', (steps) => {
    background(steps);
    owns(steps);
    clockReads(steps);
    resolvesFromBearer(steps);
    hasPrincipal(steps);
    verifierReports(steps);
    clockReads(steps);
    resolvesFromBearer(steps);
    noPrincipal(steps);
    verifierReports(steps);
    steps.and('the connector verifier should refuse the raw token', async () => {
      expect(await createTokenVerifier(deps()).verifyRaw(raw)).toBeNull();
    });
  });

  test('A token without a stored end ends 90 days after its creation (spec 070)', (steps) => {
    background(steps);
    owns(steps);
    clockReads(steps);
    resolvesFromBearer(steps);
    hasPrincipal(steps);
    clockReads(steps);
    resolvesFromBearer(steps);
    noPrincipal(steps);
  });

  test("A reviewer's token resolves to nothing, wherever it is used (Git Issue #61)", (steps) => {
    background(steps);
    owns(steps);
    steps.and(/^"(.*)" now has the role "(.*)"$/, (email: string, role: string) => {
      allowlist.set(email, role as Role);
    });
    steps.when(/^the principal is resolved from that token as a Bearer header$/, () => resolve(`Bearer ${raw}`));
    noPrincipal(steps);
    steps.and('the connector verifier should refuse the raw token', async () => {
      expect(await createTokenVerifier(deps()).verifyRaw(raw)).toBeNull();
    });
  });
});
