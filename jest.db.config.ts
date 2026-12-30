import type { Config } from 'jest';

/**
 * `npm run test:db`: the scenarios that need Postgres, against a throwaway database the global setup creates from
 * DATABASE_URL (local only) and the teardown drops. Runs in band: every file shares that one database.
 * Keep `moduleNameMapper` and `transform` in step with jest.config.ts (Jest loads config files as plain ESM, so one
 * cannot import the other without an extension tsc refuses).
 */
const config: Config = {
  testEnvironment: 'node',
  // API and database scenarios build a whole app or a database, and a loaded machine can stall Postgres for many
  // seconds; above the pool's wait for a connection (TEST_CONNECT_TIMEOUT_MS in test/support/database.ts).
  testTimeout: 60000,
  roots: ['<rootDir>/src', '<rootDir>/test'],
  // Plus every API scenario, run on Postgres instead of the mocks: test/support/test-app.ts.
  testMatch: ['**/*.db.steps.ts', '**/src/shared/db/**/*.steps.ts', '**/*.api.steps.ts'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    '^@test/(.*)$': '<rootDir>/test/$1',
  },
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: { module: 'CommonJS', verbatimModuleSyntax: false } }],
  },
  globalSetup: '<rootDir>/test/support/db-global-setup.ts',
  globalTeardown: '<rootDir>/test/support/db-global-teardown.ts',
  setupFilesAfterEnv: ['<rootDir>/test/support/db-setup.ts'],
  collectCoverageFrom: ['src/**/*.repository.postgres.ts', 'src/shared/db/**/*.ts', '!src/**/__tests__/**'],
  coverageThreshold: { global: { branches: 80, functions: 80, lines: 80, statements: 80 } },
  coverageDirectory: '<rootDir>/coverage/db',
};

export default config;
