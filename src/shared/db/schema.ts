// Aggregates every feature's tables so Drizzle and drizzle-kit see a single schema.
// Relative imports here: drizzle-kit loads this file outside the Vite/Jest alias setup.
export * from '../../features/learners/learners.schema';
