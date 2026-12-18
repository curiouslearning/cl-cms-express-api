import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresAuditLogRepository } from '../audit-log.repository.postgres';
import { auditLogRepositoryContract } from './audit-log.repository.contract';

// The same contract against Postgres (npm run test:db): a freshly seeded database per scenario.
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'audit-log.repository.feature'))],
  [
    auditLogRepositoryContract(async () => {
      await resetTestDatabase();
      return createPostgresAuditLogRepository(testDatabase().db);
    }),
  ],
);
