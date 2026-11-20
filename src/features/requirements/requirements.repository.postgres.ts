import { and, desc, eq, sql } from 'drizzle-orm';
import type { Database } from '@/shared/db/client';
import { isUniqueViolation, single } from '@/shared/db/rows';
import { ConflictError } from '@/shared/http/errors';
import type { ActivationRecord, RequirementsRepository, ScopeKey } from './requirements.repository';
import {
  engineRequirementVersionsTable as versions,
  requirementActivationsTable as activations,
} from './requirements.schema';

const versionsIn = (scope: ScopeKey) =>
  and(eq(versions.engineSlug, scope.engineSlug), eq(versions.coreSlug, scope.coreSlug));

const withoutSeq = ({ seq: _seq, ...row }: typeof activations.$inferSelect): ActivationRecord => row;

/** Postgres implementation of RequirementsRepository; behaves like the mock. */
export function createPostgresRequirementsRepository(db: Database): RequirementsRepository {
  return {
    listVersions: (scope) => db.select().from(versions).where(versionsIn(scope)).orderBy(desc(versions.revision)),

    findVersion: async (scope, revision) =>
      (
        await db
          .select()
          .from(versions)
          .where(and(versionsIn(scope), eq(versions.revision, revision)))
      )[0],

    insertNext: async (row) => {
      const next = sql<number>`(select coalesce(max(${versions.revision}), 0) + 1 from ${versions} where ${versionsIn(row)})`;
      try {
        const rows = await db
          .insert(versions)
          .values({ ...row, revision: next })
          .returning();
        return single(rows, 'requirement version');
      } catch (error: unknown) {
        if (isUniqueViolation(error)) throw new ConflictError('Another version was saved at the same moment; try again');
        throw error;
      }
    },

    listActivations: async (scope) =>
      (
        await db
          .select()
          .from(activations)
          .where(and(eq(activations.engineSlug, scope.engineSlug), eq(activations.coreSlug, scope.coreSlug)))
          .orderBy(desc(activations.seq))
      ).map(withoutSeq),

    insertActivation: async (row) => withoutSeq(single(await db.insert(activations).values(row).returning(), 'activation')),
  };
}
