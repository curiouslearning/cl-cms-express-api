import type { StepDefinitions } from 'jest-cucumber';
import type { ClaimResult, UploadClaimsRepository } from '../content-items.claims.repository';

export type UploadClaimsRepositoryFactory = () => Promise<UploadClaimsRepository>;

const START = Date.parse('2026-10-13T00:00:00.000Z');
const minute = (value: string): Date => new Date(START + Math.round(Number(value) * 60_000));

/** The contract every UploadClaimsRepository implementation must pass (content-items.claims.repository.feature). */
export const uploadClaimsRepositoryContract =
  (factory: UploadClaimsRepositoryFactory): StepDefinitions =>
  ({ given, when, then, and }) => {
    let repo: UploadClaimsRepository;
    let claim: ClaimResult | undefined;
    let completed: boolean | undefined;
    let race: ClaimResult[] = [];

    given('an empty upload claims repository', async () => {
      repo = await factory();
      claim = undefined;
      completed = undefined;
      race = [];
    });

    const claims = async (owner: string, key: string, at: string): Promise<void> => {
      claim = await repo.claim(key, owner, minute(at));
    };
    const completes = async (owner: string, key: string, itemId: string, fingerprint: string): Promise<void> => {
      completed = await repo.complete(key, owner, itemId, fingerprint);
    };

    when(/^"(.*)" claims "(.*)" at minute (.*)$/, claims);

    // Like UploadService.begin: `<uploader>\u0000<Idempotency-Key>`.
    when(
      /^"(.*)" claims the key "(.*)" scoped to "(.*)" at minute (.*)$/,
      async (owner: string, key: string, uploader: string, at: string) => {
        await claims(owner, `${uploader}\u0000${key}`, at);
      },
    );

    // A backslash and a zero, not a NUL: must not collide with the scoped key above.
    when(/^"(.*)" claims the literal key "(.*)" at minute (.*)$/, claims);

    given(/^"(.*)" claimed "(.*)" at minute (.*)$/, async (owner: string, key: string, at: string) => {
      await claims(owner, key, at);
      expect(claim?.status).toBe('claimed');
    });

    then(/^the claim should be "(claimed|pending)"$/, (status: string) => {
      expect(claim).toEqual({ status });
    });

    then(/^the claim should be done for item "(.*)" with fingerprint "(.*)"$/, (itemId: string, fingerprint: string) => {
      expect(claim).toEqual({ status: 'done', itemId, fingerprint });
    });

    and(/^"(.*)" should hold "(.*)"$/, async (owner: string, key: string) => {
      expect(await repo.holds(key, owner)).toBe(true);
    });

    and(/^"(.*)" should not hold "(.*)"$/, async (owner: string, key: string) => {
      expect(await repo.holds(key, owner)).toBe(false);
    });

    when(/^"(.*)" completes "(.*)" with item "(.*)" and fingerprint "(.*)"$/, completes);

    given(
      /^"(.*)" completed "(.*)" with item "(.*)" and fingerprint "(.*)"$/,
      async (owner: string, key: string, itemId: string, fingerprint: string) => {
        await completes(owner, key, itemId, fingerprint);
        expect(completed).toBe(true);
      },
    );

    then(/^the completion should report (true|false)$/, (expected: string) => {
      expect(completed).toBe(expected === 'true');
    });

    when(/^"(.*)" releases "(.*)"$/, async (owner: string, key: string) => {
      await repo.release(key, owner);
    });

    when(/^"(.*)" and "(.*)" claim "(.*)" at the same time$/, async (first: string, second: string, key: string) => {
      race = await Promise.all([repo.claim(key, first, minute('0')), repo.claim(key, second, minute('0'))]);
    });

    then('exactly one claim should be "claimed" and the other "pending"', () => {
      expect(race.map((result) => result.status).sort()).toEqual(['claimed', 'pending']);
    });
  };
