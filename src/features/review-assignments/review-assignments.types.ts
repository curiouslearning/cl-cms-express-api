import type { RecordedType } from '@/features/library';

/** What is reviewed. Games join in slice 2 of Git Issue #62. */
export const ASSIGNMENT_KINDS = ['asset'] as const;
export type AssignmentKind = (typeof ASSIGNMENT_KINDS)[number];

/** What each asset of an assignment is asked about. */
export const CHECKLISTS = ['text-audio', 'audio', 'text'] as const;
export type Checklist = (typeof CHECKLISTS)[number];

export const CHECK_SUBJECTS = ['text', 'recording'] as const;
export type CheckSubject = (typeof CHECK_SUBJECTS)[number];

/** Yes, Problem and "I can't check this". */
export const VERDICTS = ['ok', 'problem', 'skipped'] as const;
export type Verdict = (typeof VERDICTS)[number];

export const ASSIGNMENT_STATES = ['open', 'overdue', 'done', 'cancelled'] as const;
export type AssignmentState = (typeof ASSIGNMENT_STATES)[number];

/** Counted in assets. */
export interface AssignmentProgress {
  items: number;
  /** Assets with every check answered. */
  done: number;
  /** Assets with a check answered `problem`. */
  problems: number;
}

/** Someone who can be assigned. */
export interface ReviewerRef {
  id: string;
  email: string;
}

export interface Assignment {
  id: string;
  kind: AssignmentKind;
  language: string;
  title: string;
  checklist: Checklist;
  /** Null for a caller who is not an editor. `canReview` is false once the person was removed or is no longer an editor. */
  reviewer: (ReviewerRef & { canReview: boolean }) | null;
  /** `YYYY-MM-DD`. */
  dueOn: string;
  state: AssignmentState;
  progress: AssignmentProgress;
  createdAt: string;
  /** Email, for editors only. */
  createdBy: string | null;
}

export interface AssignmentCheck {
  id: string;
  subject: CheckSubject;
  soundId: string | null;
  /** Null while the check is open. */
  verdict: Verdict | null;
  comment: string | null;
  answeredAt: string | null;
  /** Email of who gave the answer, who need not be the reviewer any more; for editors only. */
  answeredBy: string | null;
}

/** One asset of an assignment with its checks. */
export interface AssignmentItem {
  assetId: string;
  type: RecordedType;
  /** The asset's text now; a deleted asset's last one. */
  text: string;
  deleted: boolean;
  checks: AssignmentCheck[];
}

export interface AssignmentWithItems extends Assignment {
  items: AssignmentItem[];
}

export interface AssignmentPage {
  items: Assignment[];
  total: number;
  limit: number;
  offset: number;
}

/** What the reviewer looks at: the asset as it is now. */
export interface AssignmentItemDetail extends AssignmentItem {
  gloss: string | null;
  imageUrl: string | null;
  /** Names the content an answer is about; null for a deleted asset. */
  contentMarker: string | null;
  /** Whether that content is another one than its last review (R-61) was about; false for a deleted asset. */
  changedSince: boolean;
  /** The recordings it serves now. `label`: the phoneme of a letter's sound; `changedSince`: as the asset's, of the recording's own review. */
  recordings: { soundId: string | null; label: string | null; audioVersionId: string; fileUrl: string; changedSince: boolean }[];
}

export interface CreatedAssignment {
  assignment: Assignment;
  /** Assets of the selection with nothing to ask about: audio only, and no recording. */
  leftOut: number;
}
