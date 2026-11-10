import type { Config } from 'jest';

const config: Config = {
  testEnvironment: 'node',
  // API and database scenarios build a whole app or a database; under CPU load the 5 s default is too tight.
  testTimeout: 20000,
  roots: ['<rootDir>/src', '<rootDir>/test'],
  testMatch: ['**/*.steps.ts'],
  // `*.db.steps.ts` need Postgres: they run only in `npm run test:db` (jest.db.config.ts).
  testPathIgnorePatterns: ['/node_modules/', '\\.db\\.steps\\.ts$'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    '^@test/(.*)$': '<rootDir>/test/$1',
  },
  transform: {
    '^.+\\.ts$': [
      'ts-jest',
      {
        // Jest runs CommonJS; everything else (strictness, paths) comes from tsconfig.json.
        tsconfig: { module: 'CommonJS', verbatimModuleSyntax: false },
      },
    ],
  },
  // Code that needs a database is measured by `npm run test:db` instead (spec 008, research R11).
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/server.ts',
    '!src/**/__tests__/**',
    '!src/**/*.repository.postgres.ts',
    '!src/shared/db/**',
  ],
  coverageThreshold: { global: { branches: 80, functions: 80, lines: 80, statements: 80 } },
};

export default config;
