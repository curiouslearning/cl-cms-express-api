import { defineFeature, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import type { LearnersRepository } from '../learners.repository';
import type { LearnerRow } from '../learners.schema';
import { createLearnersService } from '../learners.service';
import type { Learner } from '../learners.types';

const feature = loadFeature(featurePath(__dirname, 'learners.service.feature'));

/** In-memory fake so the service is exercised without a database. */
function createFakeRepository(): LearnersRepository & { rows: Map<string, LearnerRow> } {
  const rows = new Map<string, LearnerRow>();
  return {
    rows,
    findAll: () => [...rows.values()],
    findById: (id) => rows.get(id),
    findByEmail: (email) => [...rows.values()].find((row) => row.email === email),
    insert: (row) => {
      rows.set(row.id, row);
      return row;
    },
    deleteById: (id) => rows.delete(id),
  };
}

defineFeature(feature, (test) => {
  let repository: ReturnType<typeof createFakeRepository>;
  let clock: Date;
  let nextId: string;
  let created: Learner;
  let thrown: unknown;

  const service = () =>
    createLearnersService({ repository, now: () => clock, generateId: () => nextId });

  const capture = (fn: () => unknown): void => {
    try {
      fn();
    } catch (error: unknown) {
      thrown = error;
    }
  };

  beforeEach(() => {
    repository = createFakeRepository();
    clock = new Date();
    nextId = 'generated-id';
    thrown = undefined;
  });

  test('Creating a learner assigns an id and a creation timestamp', ({ given, and, when, then }) => {
    given(/^the clock reads "(.*)"$/, (iso: string) => {
      clock = new Date(iso);
    });
    and(/^the next generated id is "(.*)"$/, (id: string) => {
      nextId = id;
    });
    when(/^I create a learner named "(.*)" with email "(.*)"$/, (name: string, email: string) => {
      created = service().create({ name, email });
    });
    then(/^the created learner should have id "(.*)"$/, (id: string) => {
      expect(created.id).toBe(id);
    });
    and(/^the created learner should have been created at "(.*)"$/, (iso: string) => {
      expect(created.createdAt).toBe(iso);
    });
  });

  test('Email addresses must be unique', ({ given, when, then }) => {
    given(/^a learner with email "(.*)" is already stored$/, (email: string) => {
      repository.insert({ id: 'existing', name: 'Existing', email, createdAt: clock });
    });
    when(
      /^I try to create a learner named "(.*)" with email "(.*)"$/,
      (name: string, email: string) => {
        capture(() => service().create({ name, email }));
      },
    );
    then(/^a "(.*)" should be raised$/, (errorName: string) => {
      expect(thrown).toBeInstanceOf(Error);
      expect((thrown as Error).name).toBe(errorName);
    });
  });

  test('Removing a learner that does not exist', ({ when, then }) => {
    when(/^I try to remove the learner "(.*)"$/, (id: string) => {
      capture(() => {
        service().remove(id);
      });
    });
    then(/^a "(.*)" should be raised$/, (errorName: string) => {
      expect((thrown as Error).name).toBe(errorName);
    });
  });
});
