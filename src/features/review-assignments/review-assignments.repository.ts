import type { UnitHandle } from '@/shared/data/unit-of-work';
import type { reviewAssignmentChecksTable, reviewAssignmentsTable } from './review-assignments.schema';
import type { AssignmentProgress, Verdict } from './review-assignments.types';

/** A stored assignment; `seq` is its order of creation. */
export type AssignmentRecord = typeof reviewAssignmentsTable.$inferSelect;
/** A stored check. */
export type CheckRecord = typeof reviewAssignmentChecksTable.$inferSelect;

export type NewAssignment = Omit<AssignmentRecord, 'seq' | 'cancelledAt' | 'cancelledBy'>;
export type NewCheck = Pick<CheckRecord, 'id' | 'position' | 'place' | 'assetId' | 'assetType' | 'subject' | 'soundId'>;

/** An assignment with its progress, counted from its checks. */
export interface StoredAssignment {
  assignment: AssignmentRecord;
  progress: AssignmentProgress;
}

export interface AssignmentFilter {
  languageCode?: string | undefined;
  reviewerId?: string | undefined;
}

export type AssignmentChange = Partial<Pick<AssignmentRecord, 'title' | 'dueOn' | 'reviewerId' | 'cancelledAt' | 'cancelledBy'>>;

export interface CheckAnswer {
  assignmentId: string;
  checkId: string;
  /** Who answers: refused when the assignment is another person's by now. */
  reviewerId: string;
  verdict: Verdict;
  comment: string | null;
  audioVersionId: string | null;
  answeredAt: Date;
  answeredBy: string;
}

/** `state-set`: a Skip on a check answered Yes or Problem, whose state would stay. */
export type AnswerOutcome = 'answered' | 'not-found' | 'not-reviewer' | 'cancelled' | 'state-set';

/** Whether a check takes an answer; the rule both implementations decide on, holding the assignment. */
export const answerOutcome = (assignment: AssignmentRecord | undefined, check: Pick<CheckRecord, 'verdict'> | undefined, { reviewerId, verdict }: Pick<CheckAnswer, 'reviewerId' | 'verdict'>): AnswerOutcome => {
  if (!assignment) return 'not-found';
  if (assignment.reviewerId !== reviewerId) return 'not-reviewer';
  if (assignment.cancelledAt !== null) return 'cancelled';
  if (!check) return 'not-found';
  return verdict === 'skipped' && (check.verdict === 'ok' || check.verdict === 'problem') ? 'state-set' : 'answered';
};

/**
 * Data-access port for review assignments and their checks (Git Issue #62). Implementations:
 * `review-assignments.repository.mock.ts` and `review-assignments.repository.postgres.ts`; both pass
 * `__tests__/review-assignments.repository.feature`.
 */
export interface ReviewAssignmentsRepository {
  /** Stores an assignment with its checks, holding the language, so its delete leaves neither behind; `no-language` when it is gone. */
  insert: (assignment: NewAssignment, checks: readonly NewCheck[]) => Promise<'stored' | 'no-language'>;
  /** Every assignment that matches, newest first. */
  findAll: (filter?: AssignmentFilter) => Promise<StoredAssignment[]>;
  findById: (id: string) => Promise<StoredAssignment | undefined>;
  /** An assignment's checks by position, then place. */
  checksOf: (id: string) => Promise<CheckRecord[]>;
  /** Changes an assignment that is not cancelled, holding its row; `done`: it was to be cancelled, and every check is answered. */
  update: (id: string, change: AssignmentChange) => Promise<'updated' | 'not-found' | 'cancelled' | 'done'>;
  /**
   * Stores an answer in the caller's unit, over an earlier one. It decides (`answerOutcome`) holding the assignment, to the
   * end of the unit, so cancelling, reassigning and answering run one after the other. Anything but `answered` stored
   * nothing, and the caller undoes its unit.
   */
  answer: (answer: CheckAnswer, unit: UnitHandle) => Promise<AnswerOutcome>;
}
