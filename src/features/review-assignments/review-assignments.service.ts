import { randomUUID } from 'node:crypto';
import type { PreparedReview, RecordedType, ReviewsService } from '@/features/library';
import type { UnitOfWork } from '@/shared/data/unit-of-work';
import { CodedConflictError, ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/shared/http/errors';
import type { AnswerOutcome, CheckRecord, NewCheck, ReviewAssignmentsRepository, StoredAssignment } from './review-assignments.repository';
import type {
  Assignment,
  AssignmentCheck,
  AssignmentItem,
  AssignmentItemDetail,
  AssignmentPage,
  AssignmentState,
  AssignmentWithItems,
  Checklist,
  CreatedAssignment,
  ReviewerRef,
} from './review-assignments.types';
import type { AnswerInput, AssignmentSelection, CreateAssignmentInput, ListAssignmentsQuery, UpdateAssignmentInput } from './review-assignments.validation';

/** An asset of a selection: what an assignment needs of it. */
export interface SelectedAsset {
  id: string;
  type: RecordedType;
  /** Its recordings: a letter's by sound, in the order of its sounds; `null` for any other asset's one. */
  recordings: (string | null)[];
}

/** A live asset as a reviewer looks at it. */
export type LiveItem = Pick<AssignmentItemDetail, 'text' | 'gloss' | 'imageUrl' | 'changedSince' | 'recordings'> & { contentMarker: string };

/** What the feature asks of the library (wired in src/app.ts). */
export interface AssignmentLibrary {
  /** A range of the library list, in its order. */
  select: (language: string, selection: AssignmentSelection) => Promise<SelectedAsset[]>;
  /** Every asset a language ever had, with its text now or, for a deleted one, its last. */
  texts: (language: string) => Promise<Map<string, { text: string; deleted: boolean }>>;
  /** Undefined for a deleted asset. */
  item: (assetId: string) => Promise<LiveItem | undefined>;
  /** Whether a live asset (or its recording, when a version is given) still has this state, set on the content it has now. */
  stands: (assetId: string, audioVersionId: string | null, state: PreparedReview['review']['state']) => Promise<boolean>;
  /** Git Issue #40's rules: `prepare` checks everything before the unit opens, `store` adds the entry inside it. */
  reviews: Pick<ReviewsService, 'prepare' | 'store'>;
}

export interface ReviewAssignmentsDeps {
  repository: ReviewAssignmentsRepository;
  unitOfWork: UnitOfWork;
  library: AssignmentLibrary;
  language: (code: string) => Promise<{ displayName: string } | undefined>;
  /** Who can be assigned: the active admins and editors, by email. */
  assignable: () => Promise<ReviewerRef[]>;
  /** The people with these ids, removed ones too. */
  people: (ids: readonly string[]) => Promise<(ReviewerRef & { canReview: boolean })[]>;
  now?: () => Date;
  generateId?: () => string;
}

/** Who reads: `names` says whether they see who reviews and who assigned (editors only). */
export interface Viewer {
  id: string;
  names: boolean;
}

export interface AnsweredCheck {
  assignment: Assignment;
  /** The asset, and the recording version, the answer is about, for the audit log. */
  about: string[];
}

export interface ReviewAssignmentsService {
  create: (input: CreateAssignmentInput, by: { email: string }) => Promise<CreatedAssignment>;
  /** Title, due date and reviewer, and cancelling one that is not done (409); the answers so far stay. */
  update: (id: string, input: UpdateAssignmentInput, by: { email: string }) => Promise<Assignment>;
  /** A viewer without names filters by no reviewer but `me` (403). */
  list: (query: ListAssignmentsQuery, viewer: Viewer) => Promise<AssignmentPage>;
  get: (id: string, viewer: Viewer) => Promise<AssignmentWithItems>;
  /** One asset as it is now, with its checks (404 when it is not in the assignment). */
  item: (id: string, assetId: string, viewer: Viewer) => Promise<AssignmentItemDetail>;
  /** Stores the reviewer's answer and, for Yes and Problem, the review state it sets, both or neither. */
  answer: (id: string, checkId: string, input: AnswerInput, by: { id: string; email: string }) => Promise<AnsweredCheck>;
  /** Who can be assigned. */
  reviewers: () => Promise<ReviewerRef[]>;
}

const KIND_NAMES: Record<RecordedType, string> = { grapheme: 'letters', syllable: 'syllables', word: 'words', sentence: 'sentences' };
const STATE_NAMES: Record<NonNullable<AssignmentSelection['review']>, string> = {
  notReviewed: 'not reviewed',
  aiChecked: 'AI checked',
  nativeReviewed: 'native reviewed',
  problemFound: 'problem found',
  changed: 'changed since review',
};

const invalid = (field: string, message: string): ValidationError => new ValidationError(message, [{ path: field.split('.'), message }]);

/** The day in UTC, as `dueOn` is written. */
const dayOf = (at: Date): string => at.toISOString().slice(0, 10);

const stateOf = ({ assignment, progress }: StoredAssignment, today: string): AssignmentState => {
  if (assignment.cancelledAt !== null) return 'cancelled';
  if (progress.done === progress.items) return 'done';
  return assignment.dueOn < today ? 'overdue' : 'open';
};

const STATE_ORDER: readonly AssignmentState[] = ['overdue', 'open', 'done', 'cancelled'];
interface Dated {
  stored: StoredAssignment;
  state: AssignmentState;
}
/** What is late first, then what is due first; what needs nobody any more last, the newest first. */
const byUrgency = (a: Dated, b: Dated): number => {
  if (a.state !== b.state) return STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state);
  const [left, right] = [a.stored.assignment, b.stored.assignment];
  const runs = a.state === 'overdue' || a.state === 'open';
  if (runs && left.dueOn !== right.dueOn) return left.dueOn < right.dueOn ? -1 : 1;
  return runs ? left.seq - right.seq : right.seq - left.seq;
};

/** The checks a checklist asks about an asset; none when it has nothing to ask about. */
const checksFor = (checklist: Checklist, { recordings }: SelectedAsset): Pick<NewCheck, 'subject' | 'soundId'>[] => [
  ...(checklist === 'audio' ? [] : [{ subject: 'text' as const, soundId: null }]),
  ...(checklist === 'text' ? [] : recordings.map((soundId) => ({ subject: 'recording' as const, soundId }))),
];

const checkView = ({ id, subject, soundId, verdict, comment, answeredAt, answeredBy }: CheckRecord, names: boolean): AssignmentCheck => ({
  id,
  subject,
  soundId,
  verdict,
  comment,
  answeredAt: answeredAt?.toISOString() ?? null,
  answeredBy: names ? answeredBy : null,
});

const missing = (id: string): NotFoundError => new NotFoundError(`Review assignment "${id}" not found`);
const cancelled = (): ConflictError => new ConflictError('This review assignment was cancelled: it takes no more answers or changes');
const contentChanged = (message: string): CodedConflictError => new CodedConflictError('REVIEW_CONTENT_CHANGED', message);

const DELETED = 'This item was deleted from the library. It can only be skipped';
const OTHER_RECORDING = 'The recording was replaced or removed since it was heard. Load the item again';
/** Whether a check's recording is this version now. */
const serves = (live: LiveItem | undefined, soundId: string | null, audioVersionId: string | undefined): boolean =>
  live?.recordings.some((recording) => recording.soundId === soundId && recording.audioVersionId === audioVersionId) ?? false;

/** What an answer that was not stored is refused with. */
const refusal = (outcome: Exclude<AnswerOutcome, 'answered' | 'repeated'>, assignmentId: string): Error => {
  switch (outcome) {
    case 'not-found':
      return missing(assignmentId);
    case 'not-reviewer':
      return new ForbiddenError('Only the person this review is assigned to can answer it');
    case 'cancelled':
      return cancelled();
    case 'state-set':
      return new ConflictError('This check was already answered, and the review state it set stays. Answer Yes or Problem instead of skipping it');
  }
};

/** Review assignments (R-65, Git Issue #62): who reviews which assets by when, and what they answered. */
export function createReviewAssignmentsService({
  repository,
  unitOfWork,
  library,
  language,
  assignable,
  people,
  now = () => new Date(),
  generateId = randomUUID,
}: ReviewAssignmentsDeps): ReviewAssignmentsService {
  const views = async (rows: readonly StoredAssignment[], names: boolean): Promise<Assignment[]> => {
    const today = dayOf(now());
    const reviewers = new Map((names && rows.length > 0 ? await people([...new Set(rows.map(({ assignment }) => assignment.reviewerId))]) : []).map((person) => [person.id, person]));
    return rows.map((stored) => {
      const { id, kind, languageCode, title, checklist, reviewerId, dueOn, createdAt, createdBy } = stored.assignment;
      return {
        id,
        kind,
        language: languageCode,
        title,
        checklist,
        reviewer: reviewers.get(reviewerId) ?? null,
        dueOn,
        state: stateOf(stored, today),
        progress: stored.progress,
        createdAt: createdAt.toISOString(),
        createdBy: names ? createdBy : null,
      };
    });
  };
  const find = async (id: string): Promise<StoredAssignment> => {
    const stored = await repository.findById(id);
    if (!stored) throw missing(id);
    return stored;
  };
  const view = async (id: string, names = true): Promise<Assignment> => {
    const [assignment] = await views([await find(id)], names);
    if (!assignment) throw missing(id);
    return assignment;
  };

  const checkDue = (dueOn: string): void => {
    if (dueOn < dayOf(now())) throw invalid('dueOn', 'The due date has passed');
  };
  /** The person a reviewer is named by, when they can be assigned. */
  const reviewerNamed = async (reviewer: CreateAssignmentInput['reviewer']): Promise<ReviewerRef> => {
    const all = await assignable();
    const found = all.find((person) => ('id' in reviewer ? person.id === reviewer.id : person.email.toLowerCase() === reviewer.email.toLowerCase()));
    if (!found) throw invalid('id' in reviewer ? 'reviewerId' : 'reviewerEmail', 'Only an admin or editor of the CMS can be assigned');
    return found;
  };

  /** An assignment's checks by asset, in order. */
  const itemsOf = (checks: readonly CheckRecord[], texts: Awaited<ReturnType<AssignmentLibrary['texts']>>, names: boolean): AssignmentItem[] => {
    const items = new Map<string, AssignmentItem>();
    for (const check of checks) {
      const { text, deleted } = texts.get(check.assetId) ?? { text: '', deleted: true };
      const item = items.get(check.assetId) ?? { assetId: check.assetId, type: check.assetType as RecordedType, text, deleted, checks: [] };
      item.checks.push(checkView(check, names));
      items.set(check.assetId, item);
    }
    return [...items.values()];
  };

  /** Checks an answer against what the check asks and what the asset is now, and prepares the review it adds; none for Skip. */
  const reviewOf = async ({ subject, soundId, assetId }: CheckRecord, { verdict, comment, contentMarker, audioVersionId }: AnswerInput, email: string): Promise<PreparedReview | undefined> => {
    if (verdict !== 'ok' && !comment) throw invalid('comment', verdict === 'problem' ? 'Say what the problem is' : 'Say why it cannot be checked');
    if (verdict === 'skipped') {
      // It needs to name no recording; one it names is kept and put on record, so it must be the one the check serves.
      if (subject === 'recording' && audioVersionId !== undefined && !serves(await library.item(assetId), soundId, audioVersionId)) throw contentChanged(OTHER_RECORDING);
      return undefined;
    }
    if (contentMarker === undefined) throw invalid('contentMarker', 'Say which content the answer is about');
    if (subject === 'recording' && audioVersionId === undefined) throw invalid('audioVersionId', 'Say which recording the answer is about');
    const live = await library.item(assetId);
    if (!live) throw contentChanged(DELETED);
    if (subject === 'recording' && !serves(live, soundId, audioVersionId)) throw contentChanged(OTHER_RECORDING);
    return library.reviews.prepare(
      subject === 'recording' && audioVersionId !== undefined ? { audioVersionId } : { assetId },
      { state: verdict === 'ok' ? 'nativeReviewed' : 'problemFound', comment, contentMarker },
      { email, credential: 'session' },
    );
  };

  const answer: ReviewAssignmentsService['answer'] = async (id, checkId, input, by) => {
    const { assignment } = await find(id);
    if (assignment.reviewerId !== by.id) throw refusal('not-reviewer', id);
    if (assignment.cancelledAt !== null) throw cancelled();
    const check = (await repository.checksOf(id)).find((row) => row.id === checkId);
    if (!check) throw new NotFoundError(`Check "${checkId}" is not in this review assignment`);
    if (input.verdict === 'skipped' && check.verdict !== null && check.verdict !== 'skipped') throw refusal('state-set', id);
    const audioVersionId = (check.subject === 'recording' ? input.audioVersionId : undefined) ?? null;
    const comment = input.comment ?? null;
    const about = [check.assetId, ...(audioVersionId === null ? [] : [audioVersionId])];
    let outcome: AnswerOutcome | undefined;
    try {
      // Every read before the unit opens: inside it only its own connection is used (plan.md, "One unit of work").
      const review = await reviewOf(check, input, by.email);
      const same = check.verdict === input.verdict && check.comment === comment && check.audioVersionId === audioVersionId && check.answeredBy === by.email;
      // Sent twice by one person: the answer and the state it set are there, so the history gets no second entry.
      if (same && (review === undefined || (await library.stands(check.assetId, audioVersionId, review.review.state)))) return { assignment: await view(id), about };
      await unitOfWork.run(async (unit) => {
        if (review) await library.reviews.store(review, unit);
        outcome = await repository.answer(
          { assignmentId: id, checkId, reviewerId: by.id, verdict: input.verdict, comment, audioVersionId, answeredAt: now(), answeredBy: by.email, seenAt: check.answeredAt },
          unit,
        );
        if (outcome === 'repeated') throw new Error('This answer was stored since its check was read');
        if (outcome !== 'answered') throw refusal(outcome, id);
      });
    } catch (error: unknown) {
      // Its other copy won, and this unit is undone: look at it again as an answer sent twice.
      if (outcome === 'repeated') return answer(id, checkId, input, by);
      // The asset or its recording went between the reads and the write, or both with their language.
      if (error instanceof NotFoundError && (await repository.findById(id))) throw contentChanged((await library.item(check.assetId)) ? OTHER_RECORDING : DELETED);
      throw error;
    }
    return { assignment: await view(id), about };
  };

  return {
    create: async ({ language: code, selection, checklist, reviewer, dueOn, title }, by) => {
      const known = await language(code);
      if (!known) throw new NotFoundError(`Unknown language "${code}"`);
      checkDue(dueOn);
      const { id: reviewerId } = await reviewerNamed(reviewer);
      const selected = await library.select(code, selection);
      const asked = selected.map((asset) => ({ asset, checks: checksFor(checklist, asset) })).filter(({ checks }) => checks.length > 0);
      if (asked.length === 0) throw invalid('selection', selected.length === 0 ? 'Nothing in the library matches this selection' : 'Nothing in this selection has a recording to review');
      const { type, review, from } = selection;
      const made = `${known.displayName} ${KIND_NAMES[type]} ${String(from)}–${String(from + selected.length - 1)}${review === undefined ? '' : ` (${STATE_NAMES[review]})`}`;
      const id = generateId();
      const outcome = await repository.insert(
        { id, kind: 'asset', languageCode: code, title: title ? title : made.slice(0, 200), checklist, reviewerId, dueOn, createdAt: now(), createdBy: by.email },
        asked.flatMap(({ asset, checks }, index) =>
          checks.map((check, place) => ({ id: generateId(), position: index + 1, place, assetId: asset.id, assetType: asset.type, ...check })),
        ),
      );
      if (outcome === 'no-language') throw new NotFoundError(`Unknown language "${code}"`);
      return { assignment: await view(id), leftOut: selected.length - asked.length };
    },

    update: async (id, { title, dueOn, reviewerId, cancelled: cancel }, by) => {
      const { assignment } = await find(id);
      if (assignment.cancelledAt !== null) throw cancelled();
      if (dueOn !== undefined && dueOn !== assignment.dueOn) checkDue(dueOn);
      if (reviewerId !== undefined && reviewerId !== assignment.reviewerId) await reviewerNamed({ id: reviewerId });
      const outcome = await repository.update(id, {
        ...(title === undefined ? {} : { title }),
        ...(dueOn === undefined ? {} : { dueOn }),
        ...(reviewerId === undefined ? {} : { reviewerId }),
        ...(cancel === undefined ? {} : { cancelledAt: now(), cancelledBy: by.email }),
      });
      if (outcome === 'not-found') throw missing(id);
      if (outcome === 'cancelled') throw cancelled();
      if (outcome === 'done') throw new ConflictError('This review assignment is done, so it cannot be cancelled');
      return view(id);
    },

    list: async ({ language: languageCode, reviewer, state, limit, offset }, viewer) => {
      // Else the filter would tell who reviews to someone the names are kept from.
      if (!viewer.names && reviewer !== undefined && reviewer !== 'me') throw new ForbiddenError('Only an editor can list the assignments of someone else. Use reviewer=me');
      const today = dayOf(now());
      const matches = (await repository.findAll({ languageCode, reviewerId: reviewer === 'me' ? viewer.id : reviewer }))
        .map((stored) => ({ stored, state: stateOf(stored, today) }))
        .filter((row) => state === undefined || row.state === state)
        .sort(byUrgency);
      const page = matches.slice(offset, offset + limit).map(({ stored }) => stored);
      return { items: await views(page, viewer.names), total: matches.length, limit, offset };
    },

    get: async (id, viewer) => {
      const assignment = await view(id, viewer.names);
      return { ...assignment, items: itemsOf(await repository.checksOf(id), await library.texts(assignment.language), viewer.names) };
    },

    item: async (id, assetId, viewer) => {
      const { assignment } = await find(id);
      const checks = (await repository.checksOf(id)).filter((check) => check.assetId === assetId);
      const live = await library.item(assetId);
      const texts = live ? new Map([[assetId, { text: live.text, deleted: false }]]) : await library.texts(assignment.languageCode);
      const [item] = itemsOf(checks, texts, viewer.names);
      if (!item) throw new NotFoundError(`"${assetId}" is not in this review assignment`);
      return live ? { ...item, ...live } : { ...item, deleted: true, gloss: null, imageUrl: null, contentMarker: null, changedSince: false, recordings: [] };
    },

    answer,

    reviewers: assignable,
  };
}
