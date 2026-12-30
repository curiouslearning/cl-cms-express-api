import { asMockUnit } from '@/shared/data/unit-of-work';
import { answerOutcome, type AssignmentRecord, type CheckRecord, type ReviewAssignmentsRepository, type StoredAssignment } from './review-assignments.repository';
import type { AssignmentProgress } from './review-assignments.types';

export interface MockReviewAssignmentsOptions {
  languageExists?: (code: string) => Promise<boolean>;
  /** The keyed lock the language delete holds (shared by the mock repositories). */
  lockLanguage?: <T>(code: string, run: () => Promise<T>) => Promise<T>;
}

const progressOf = (checks: readonly CheckRecord[]): AssignmentProgress => {
  const assetsWith = (matches: (check: CheckRecord) => boolean): number => new Set(checks.filter(matches).map(({ assetId }) => assetId)).size;
  const items = assetsWith(() => true);
  return { items, done: items - assetsWith(({ verdict }) => verdict === null), problems: assetsWith(({ verdict }) => verdict === 'problem') };
};

/** In-memory review assignments (Git Issue #62). */
export function createMockReviewAssignmentsRepository({ languageExists = () => Promise.resolve(true), lockLanguage = (_code, run) => run() }: MockReviewAssignmentsOptions = {}): ReviewAssignmentsRepository & {
  /** Called by the language delete, which holds the lock. */
  deleteByLanguage: (languageCode: string) => Promise<void>;
} {
  const rows = new Map<string, { assignment: AssignmentRecord; checks: CheckRecord[] }>();
  let seq = 0;
  const stored = ({ assignment, checks }: { assignment: AssignmentRecord; checks: CheckRecord[] }): StoredAssignment => ({ assignment: { ...assignment }, progress: progressOf(checks) });

  return {
    insert: (assignment, checks) =>
      lockLanguage(assignment.languageCode, async () => {
        if (!(await languageExists(assignment.languageCode))) return 'no-language';
        rows.set(assignment.id, {
          assignment: { ...assignment, cancelledAt: null, cancelledBy: null, seq: ++seq },
          checks: checks.map((check) => ({ ...check, assignmentId: assignment.id, verdict: null, comment: null, audioVersionId: null, answeredAt: null, answeredBy: null })),
        });
        return 'stored';
      }),
    findAll: ({ languageCode, reviewerId } = {}) =>
      Promise.resolve(
        [...rows.values()]
          .filter(({ assignment }) => (languageCode === undefined || assignment.languageCode === languageCode) && (reviewerId === undefined || assignment.reviewerId === reviewerId))
          .sort((a, b) => b.assignment.seq - a.assignment.seq)
          .map(stored),
      ),
    findById: (id) => {
      const row = rows.get(id);
      return Promise.resolve(row && stored(row));
    },
    checksOf: (id) => Promise.resolve((rows.get(id)?.checks ?? []).map((check) => ({ ...check })).sort((a, b) => a.position - b.position || a.place - b.place)),
    update: (id, change) => {
      const row = rows.get(id);
      if (!row) return Promise.resolve('not-found');
      if (row.assignment.cancelledAt !== null) return Promise.resolve('cancelled');
      if (change.cancelledAt && row.checks.every(({ verdict }) => verdict !== null)) return Promise.resolve('done');
      row.assignment = { ...row.assignment, ...change };
      return Promise.resolve('updated');
    },
    answer: (given, unit) => {
      const { assignmentId, checkId, reviewerId: _reviewerId, seenAt: _seenAt, ...answer } = given;
      const row = rows.get(assignmentId);
      const check = row?.checks.find(({ id }) => id === checkId);
      const outcome = answerOutcome(row?.assignment, check, given);
      if (check && outcome === 'answered') {
        const before = { ...check };
        Object.assign(check, answer);
        asMockUnit(unit).undo.push(() => Object.assign(check, before));
      }
      return Promise.resolve(outcome);
    },
    deleteByLanguage: (languageCode) => {
      for (const [id, { assignment }] of rows) if (assignment.languageCode === languageCode) rows.delete(id);
      return Promise.resolve();
    },
  };
}
