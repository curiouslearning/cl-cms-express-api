import { asc, eq } from 'drizzle-orm';
import type { Db } from '@/shared/db/client';
import { learners, type LearnerRow, type NewLearnerRow } from './learners.schema';

export interface LearnersRepository {
  findAll: () => LearnerRow[];
  findById: (id: string) => LearnerRow | undefined;
  findByEmail: (email: string) => LearnerRow | undefined;
  insert: (row: NewLearnerRow) => LearnerRow;
  deleteById: (id: string) => boolean;
}

export function createLearnersRepository(db: Db): LearnersRepository {
  return {
    findAll: () => db.select().from(learners).orderBy(asc(learners.createdAt)).all(),
    findById: (id) => db.select().from(learners).where(eq(learners.id, id)).get(),
    findByEmail: (email) => db.select().from(learners).where(eq(learners.email, email)).get(),
    insert: (row) => db.insert(learners).values(row).returning().get(),
    deleteById: (id) => db.delete(learners).where(eq(learners.id, id)).run().changes > 0,
  };
}
