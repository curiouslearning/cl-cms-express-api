import type { StepDefinitions } from 'jest-cucumber';
import type { McpTokensRepository } from '../mcp-tokens.repository';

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

    when(
      /^I create the token "(.*)" for "(.*)" with hash "(.*)" at "(.*)"$/,
      async (id: string, ownerEmail: string, tokenHash: string, at: string) => {
        const row = {
          id,
          ownerEmail,
          name: `Token ${id}`,
          permission: 'edit' as const,
          tokenHash,
          last4: 'abcd',
          createdAt: new Date(at),
        };
        result = await repo.insert(row);
        expect(result).toEqual(row);
      },
    );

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
