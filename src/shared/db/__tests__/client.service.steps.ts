import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { createFakeCloudSqlConnector, type FakeCloudSqlConnector } from '@test/support/fake-cloud-sql-connector';
import { featurePath } from '@test/support/test-app';
import { CLOUD_SQL_IP_TYPES, openDatabase, type CloudSqlIpType, type DatabaseHandle } from '../client';

const POOL = { poolMax: 1, idleMs: 1_000, connectTimeoutMs: 1_000 };

const asIpType = (value: string): CloudSqlIpType => {
  const ipType = CLOUD_SQL_IP_TYPES.find((known) => known === value);
  if (!ipType) throw new Error(`Unknown IP type ${value}`);
  return ipType;
};

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let fake: FakeCloudSqlConnector;
  let handle: DatabaseHandle | undefined;
  let failure: Error | undefined;

  beforeEach(() => {
    handle = undefined;
    failure = undefined;
  });

  afterEach(async () => {
    await handle?.close();
  });

  given('a fake Cloud SQL connector', () => {
    fake = createFakeCloudSqlConnector();
  });

  given(/^a fake Cloud SQL connector that fails with "(.*)"$/, (message: string) => {
    fake = createFakeCloudSqlConnector({ failWith: message });
  });

  when(
    /^I open the Cloud SQL instance "(.*)" as "(.*)" on database "(.*)" over "(.*)"$/,
    async (instanceConnectionName: string, user: string, database: string, ipType: string) => {
      try {
        handle = await openDatabase(
          { ...POOL, cloudSql: { instanceConnectionName, user, database, ipType: asIpType(ipType) } },
          { createConnector: fake.createConnector },
        );
      } catch (error: unknown) {
        failure = error as Error;
      }
    },
  );

  when(/^I open the database URL "(.*)"$/, async (url: string) => {
    handle = await openDatabase({ ...POOL, url }, { createConnector: fake.createConnector });
  });

  when('I close the database', async () => {
    await handle?.close();
    handle = undefined;
  });

  then(/^the connector should have been asked once for "(.*)" with IAM auth over "(.*)"$/, (name: string, ipType: string) => {
    expect(failure).toBeUndefined();
    expect(fake.requests).toEqual([{ instanceConnectionName: name, authType: 'IAM', ipType }]);
  });

  and('the connector should still be open', () => {
    expect(fake.closed()).toBe(false);
  });

  then('the connector should be closed', () => {
    expect(fake.closed()).toBe(true);
  });

  then(/^opening should fail mentioning "(.*)" and "(.*)"$/, (first: string, second: string) => {
    expect(handle).toBeUndefined();
    expect(failure?.message).toContain(first);
    expect(failure?.message).toContain(second);
  });

  then('no connector should have been created', () => {
    expect(handle).toBeDefined();
    expect(fake.created()).toBe(0);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'client.service.feature'))], [steps]);
