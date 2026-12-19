import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockAuditLogRepository } from '../audit-log.repository.mock';
import { auditLogRepositoryContract } from './audit-log.repository.contract';

// The contract against the in-memory mock (default suite).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'audit-log.repository.feature'))],
  [auditLogRepositoryContract(() => Promise.resolve(createMockAuditLogRepository()))],
);
