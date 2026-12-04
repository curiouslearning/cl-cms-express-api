import { defineFeature, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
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
});
