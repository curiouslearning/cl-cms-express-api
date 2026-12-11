import type { StepDefinitions } from 'jest-cucumber';
import { ConflictError } from '@/shared/http/errors';
import type { McpTokenRecord, McpTokensRepository } from '../mcp-tokens.repository';

export type McpTokensRepositoryFactory = () => Promise<McpTokensRepository>;

/** The contract every McpTokensRepository implementation must pass (mcp-tokens.repository.feature). */
export const mcpTokensRepositoryContract =
  (factory: McpTokensRepositoryFactory): StepDefinitions =>
  ({ given, when, then, and }) => {
    let repo: McpTokensRepository;
    let result: unknown;

    given('an MCP tokens repository seeded with the fixtures', async () => {
      repo = await factory();
      result = undefined;
    });

    then(/^the tokens should be "(.*)"$/, async (expected: string) => {
      expect((await repo.findAll()).map((t) => t.id).join(', ')).toBe(expected);
    });

    then(/^the tokens of "(.*)" should be "(.*)"$/, async (owner: string, expected: string) => {
      expect((await repo.findAll(owner)).map((t) => t.id).join(', ')).toBe(expected);
    });

    const tokenRow = (id: string, ownerEmail: string, tokenHash: string, createdAt: Date, expiresAt: Date | null): McpTokenRecord => ({
      id,
      ownerEmail,
      name: `Token ${id}`,
      permission: 'edit',
      tokenHash,
      last4: 'abcd',
      createdAt,
      expiresAt,
    });

    when(
      /^I create the token "(.*)" for "(.*)" with hash "(.*)" at "(.*)"$/,
      async (id: string, ownerEmail: string, tokenHash: string, at: string) => {
        const row = tokenRow(id, ownerEmail, tokenHash, new Date(at), null);
        result = await repo.insert(row);
        expect(result).toEqual(row);
      },
    );

    when(
      /^I create the token "(.*)" for "(.*)" with hash "(.*)" ending at "(.*)"$/,
      async (id: string, ownerEmail: string, tokenHash: string, at: string) => {
        const row = tokenRow(id, ownerEmail, tokenHash, new Date('2026-12-01T00:00:00.000Z'), new Date(at));
        expect(await repo.insert(row)).toEqual(row);
      },
    );

    when(
      /^I try to create the token "(.*)" for "(.*)" with hash "(.*)" at "(.*)"$/,
      async (id: string, ownerEmail: string, tokenHash: string, at: string) => {
        result = await repo.insert(tokenRow(id, ownerEmail, tokenHash, new Date(at), null)).catch((error: unknown) => error);
      },
    );

    then('the store should refuse it as a conflict', () => {
      expect(result).toBeInstanceOf(ConflictError);
    });

    then(/^the token "(.*)" should end at "(.*)"$/, async (id: string, at: string) => {
      expect((await repo.findById(id))?.expiresAt?.toISOString()).toBe(at);
    });

    then(/^the token "(.*)" should have no stored end$/, async (id: string) => {
      const row = await repo.findById(id);
      expect(row).toBeDefined();
      expect(row?.expiresAt).toBeNull();
    });

    and(/^the token "(.*)" should have been created at "(.*)"$/, async (id: string, at: string) => {
      expect((await repo.findById(id))?.createdAt.toISOString()).toBe(at);
    });

    then(/^the token "(.*)" should be named "(.*)"$/, async (id: string, name: string) => {
      expect((await repo.findById(id))?.name).toBe(name);
    });

    and(/^the token "(.*)" should not exist$/, async (id: string) => {
      expect(await repo.findById(id)).toBeUndefined();
    });

    then(/^the hash "(.*)" should find the token "(.*)"$/, async (hash: string, id: string) => {
      expect((await repo.findByHash(hash))?.id).toBe(id);
    });

    and(/^the hash "(.*)" should find nothing$/, async (hash: string) => {
      expect(await repo.findByHash(hash)).toBeUndefined();
    });

    when(/^I delete the token "(.*)"$/, async (id: string) => {
      result = await repo.deleteById(id);
    });

    then(/^the delete should report (true|false)$/, (expected: string) => {
      expect(result).toBe(expected === 'true');
    });

    when(/^I delete every token of "(.*)"$/, async (owner: string) => {
      result = await repo.deleteByOwner(owner);
    });

    then(/^(\d+) tokens should have been removed$/, (count: string) => {
      expect(result).toBe(Number(count));
    });
  };
