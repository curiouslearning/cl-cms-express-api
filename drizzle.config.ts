import { defineConfig } from 'drizzle-kit';

/**
 * drizzle-kit reads the schema aggregator and writes versioned SQL migrations to `drizzle/`
 * (`npm run db:generate -- --name <change>`). Migrations are applied with `npm run db:migrate`, never pushed, and an
 * applied migration is never edited.
 */
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/shared/db/schema.ts',
  out: './drizzle',
  strict: true,
  verbose: true,
});
