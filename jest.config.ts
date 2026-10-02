import type { Config } from 'jest';

const config: Config = {
  testEnvironment: 'node',
  roots: ['<rootDir>/src', '<rootDir>/test'],
  testMatch: ['**/*.steps.ts'],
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
  collectCoverageFrom: ['src/**/*.ts', '!src/server.ts', '!src/**/__tests__/**'],
  coverageThreshold: { global: { branches: 80, functions: 80, lines: 80, statements: 80 } },
};

export default config;
