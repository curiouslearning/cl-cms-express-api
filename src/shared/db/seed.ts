import { seedApps } from '@/features/apps';
import { seedContentItems } from '@/features/content-items';
import { seedEngines } from '@/features/engines';
import { seedLanguages } from '@/features/languages';
import { seedManifests } from '@/features/manifests';
import { seedMcpTokens } from '@/features/mcp-tokens';
import { seedMcpOAuth } from '@/features/mcp-oauth';
import { createPostgresRegistryWriter, seedLibrary } from '@/features/library';
import { seedPhonics } from '@/features/phonics';
import { seedPublishing } from '@/features/publishing';
import { seedUsers } from '@/features/users';
import type { Database } from './client';

/**
 * Loads every feature's fixtures (the mock data) into the database. Each seeder inserts with "do nothing on
 * conflict", so a second run adds and changes nothing.
 */
export async function seedDatabase(db: Database): Promise<void> {
  await seedEngines(db);
  await seedLanguages(db);
  await seedUsers(db);
  await seedMcpTokens(db);
  await seedMcpOAuth(db);
  await seedManifests(db);
  await seedContentItems(db);
  await seedPublishing(db);
  await seedPhonics(db, createPostgresRegistryWriter());
  await seedLibrary(db, createPostgresRegistryWriter());
  await seedApps(db);
}
