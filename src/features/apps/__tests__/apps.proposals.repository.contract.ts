import type { StepDefinitions } from 'jest-cucumber';
import type { Definition } from '../apps.definition';
import type { SchemaProposalRecord, SchemaProposalsRepository } from '../apps.proposals.repository';

/** Builds a fresh, empty repository. */
export type SchemaProposalsRepositoryFactory = () => Promise<SchemaProposalsRepository>;

const at = (time: string): Date => new Date(`2026-12-21T${time}:00.000Z`);

const definitionOf = (schemaVersion: string): Definition =>
  ({ format: 'cms-definition/1', schemaVersion, root: { kind: 'object', fields: [] } }) as unknown as Definition;

const recordOf = (appId: string, itemId: string, engine: string, version: string, by: string, time: string): SchemaProposalRecord => ({
  appId,
  contentItemId: itemId,
  engineSlug: engine,
  definition: definitionOf(version),
  warnings: [{ code: 'DROPPED', severity: 'warning', message: `from ${itemId}` }] as SchemaProposalRecord['warnings'],
  uploadedBy: by,
  createdAt: at(time),
});

/** The contract every SchemaProposalsRepository implementation must pass (apps.proposals.repository.feature). */
export const schemaProposalsRepositoryContract =
  (factory: SchemaProposalsRepositoryFactory): StepDefinitions =>
  ({ given, when, then, and }) => {
    let repo: SchemaProposalsRepository;
    let removed: boolean | undefined;

    given('an empty schema proposals repository', async () => {
      repo = await factory();
      removed = undefined;
    });

    when(
      /^upload "(.*)" of engine "(.*)" proposes schema "(.*)" for app "(.*)" by "(.*)" at (\S+)$/,
      async (itemId: string, engine: string, version: string, appId: string, by: string, time: string) => {
        await repo.put(recordOf(appId, itemId, engine, version, by, time));
      },
    );

    then(
      /^app "(.*)" should have the proposal of upload "(.*)" of engine "(.*)" with schema "(.*)" by "(.*)" at (\S+)$/,
      async (appId: string, itemId: string, engine: string, version: string, by: string, time: string) => {
        expect(await repo.find(appId)).toEqual(recordOf(appId, itemId, engine, version, by, time));
      },
    );

    and(/^app "(.*)" should have no proposal$/, async (appId: string) => {
      expect(await repo.find(appId)).toBeUndefined();
    });

    when(/^I remove the proposal of app "(.*)"$/, async (appId: string) => {
      removed = await repo.remove(appId);
    });

    when(/^I remove the proposal of upload "(.*)" of app "(.*)"$/, async (itemId: string, appId: string) => {
      removed = await repo.remove(appId, itemId);
    });

    then(/^the removal should answer (true|false)$/, (answer: string) => {
      expect(removed).toBe(answer === 'true');
    });

    and(/^I change the definition of a returned proposal of app "(.*)"$/, async (appId: string) => {
      const row = await repo.find(appId);
      if (row) row.definition.schemaVersion = 'changed';
    });
  };
