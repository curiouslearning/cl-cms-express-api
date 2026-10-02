import { randomUUID } from 'node:crypto';
import { ConflictError, NotFoundError } from '@/shared/http/errors';
import type { LearnersRepository } from './learners.repository';
import type { LearnerRow } from './learners.schema';
import type { Learner } from './learners.types';
import type { CreateLearnerInput } from './learners.validation';

export interface LearnersService {
  list: () => Learner[];
  get: (id: string) => Learner;
  create: (input: CreateLearnerInput) => Learner;
  remove: (id: string) => void;
}

export interface LearnersServiceDeps {
  repository: LearnersRepository;
  now?: () => Date;
  generateId?: () => string;
}

const toLearner = (row: LearnerRow): Learner => ({
  id: row.id,
  name: row.name,
  email: row.email,
  createdAt: row.createdAt.toISOString(),
});

export function createLearnersService({
  repository,
  now = () => new Date(),
  generateId = randomUUID,
}: LearnersServiceDeps): LearnersService {
  return {
    list: () => repository.findAll().map(toLearner),

    get: (id) => {
      const row = repository.findById(id);
      if (!row) throw new NotFoundError(`Learner ${id} not found`);
      return toLearner(row);
    },

    create: (input) => {
      if (repository.findByEmail(input.email)) {
        throw new ConflictError(`A learner with email ${input.email} already exists`);
      }
      return toLearner(repository.insert({ id: generateId(), ...input, createdAt: now() }));
    },

    remove: (id) => {
      if (!repository.deleteById(id)) throw new NotFoundError(`Learner ${id} not found`);
    },
  };
}
