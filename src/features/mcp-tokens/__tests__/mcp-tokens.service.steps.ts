import { defineFeature, loadFeature } from 'jest-cucumber';
import { captureError, expectErrorNamed } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import type { Role } from '@/shared/auth/auth';
import type { McpTokensRepository } from '../mcp-tokens.repository';
import { createMockMcpTokensRepository } from '../mcp-tokens.repository.mock';
import { createMcpTokensService, hashToken } from '../mcp-tokens.service';
import type { CreatedMcpToken } from '../mcp-tokens.types';

const feature = loadFeature(featurePath(__dirname, 'mcp-tokens.service.feature'));

defineFeature(feature, (test) => {
  let repository: McpTokensRepository;
  let secret: string;
  let created: CreatedMcpToken;

  beforeEach(() => {
    repository = createMockMcpTokensRepository([]);
  });

  test('Only a hash of the token is stored', ({ given, when, then, and }) => {
    given(/^the next token secret is "(.*)"$/, (value: string) => {
      secret = value;
    });
    when(/^"(.*)" creates an "(upload|edit)" token named "(.*)"$/, async (email: string, permission: 'upload' | 'edit', name: string) => {
      const service = createMcpTokensService({ repository, generateSecret: () => secret });
      created = await service.create({ id: 'c2000000-0000-4000-8000-000000000001', email, role: 'user', credential: 'session' }, { name, permission });
    });
    then(/^the returned token should be "(.*)"$/, (token: string) => {
      expect(created.token).toBe(token);
    });
    and(/^the stored token should keep only its SHA-256 hash and last four characters "(.*)"$/, async (last4: string) => {
      const row = await repository.findById(created.id);
      expect(row?.tokenHash).toBe(hashToken(created.token));
      expect(row?.tokenHash).not.toContain(secret);
      expect(row?.last4).toBe(last4);
    });
  });

  const editor = { id: 'c2000000-0000-4000-8000-000000000001', email: 'editor@example.org', role: 'user', credential: 'session' } as const;

  test('A token ends 90 days after it is created (spec 070)', ({ given, when, then, and }) => {
    let clock = new Date();
    given(/^the clock reads "(.*)"$/, (at: string) => {
      clock = new Date(at);
    });
    when(/^"(.*)" creates an "(upload|edit)" token named "(.*)"$/, async (email: string, permission: 'upload' | 'edit', name: string) => {
      const service = createMcpTokensService({ repository, now: () => clock });
      created = await service.create({ ...editor, email }, { name, permission });
    });
    then(/^the returned token should end at "(.*)"$/, (at: string) => {
      expect(created.expiresAt).toBe(at);
    });
    and(/^the stored token should end at "(.*)"$/, async (at: string) => {
      expect((await repository.findById(created.id))?.expiresAt?.toISOString()).toBe(at);
    });
  });

  test('A token ends exactly 90 days after it is created when the clock moves while it is made (issue 142)', ({ given, when, then, and }) => {
    let reads = 0;
    let start = new Date();
    given(/^the clock reads "(.*)" and moves forward 1 ms each time it is read$/, (at: string) => {
      start = new Date(at);
    });
    when(/^"(.*)" creates an "(upload|edit)" token named "(.*)"$/, async (email: string, permission: 'upload' | 'edit', name: string) => {
      const service = createMcpTokensService({ repository, now: () => new Date(start.getTime() + reads++) });
      created = await service.create({ ...editor, email }, { name, permission });
    });
    then(/^the returned token should be created at "(.*)" and end at "(.*)"$/, (createdAt: string, expiresAt: string) => {
      expect({ createdAt: created.createdAt, expiresAt: created.expiresAt }).toEqual({ createdAt, expiresAt });
    });
    and(/^the stored token should end at "(.*)"$/, async (at: string) => {
      expect((await repository.findById(created.id))?.expiresAt?.toISOString()).toBe(at);
    });
  });

  test('A token without a stored end is listed as ending 90 days after its creation (spec 070)', ({ given, then }) => {
    given(/^"(.*)" has a token created at "(.*)" without a stored end$/, async (email: string, at: string) => {
      await repository.insert({
        id: 'old-token',
        ownerEmail: email,
        name: 'Old',
        permission: 'edit',
        tokenHash: 'old-hash',
        last4: 'abcd',
        createdAt: new Date(at),
        expiresAt: null,
      });
    });
    then(/^the token list of "(.*)" should show it ending at "(.*)"$/, async (email: string, at: string) => {
      const list = await createMcpTokensService({ repository }).list({ ...editor, email }, 'mine');
      expect(list.map((token) => token.expiresAt)).toEqual([at]);
    });
  });

  test('A reviewer cannot create a token (Git Issue #61)', ({ when, then }) => {
    let error: unknown;
    when(/^a caller with the role "(.*)" creates an "(upload|edit)" token$/, async (role: string, permission: 'upload' | 'edit') => {
      const service = createMcpTokensService({ repository });
      error = await captureError(() => service.create({ id: 'c2000000-0000-4000-8000-000000000061', email: 'reviewer@example.org', role: role as Role, credential: 'session' }, { name: 'Laptop', permission }));
    });
    then('it should be refused and no token stored', async () => {
      expectErrorNamed(error, 'ForbiddenError');
      expect(await repository.findAll(undefined)).toEqual([]);
    });
  });
});
