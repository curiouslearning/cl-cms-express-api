import { randomUUID } from 'node:crypto';
import { isReviewer, type CurrentUser, type Role } from '@/shared/auth/auth';
import { BadRequestError, ConflictError, NotFoundError } from '@/shared/http/errors';
import type { AccessChange, UserAccess } from '@/shared/http/stored';
import { isActive, NO_ADMIN, NO_LANGUAGE, sameLanguages, type Reactivation, type UserPatch, type UserRecord, type UsersRepository, type UserUpdate } from './users.repository';
import type { User } from './users.types';
import type { CreateUserInput, UpdateUserInput, UserListStatus } from './users.validation';

/** The admin making the change. */
export type Actor = Pick<CurrentUser, 'id' | 'email'>;

/** A user as an add or a change left them, and the access it gave or took (Git Issue #178); null when it did neither. */
export interface SavedUser {
  user: User;
  access: AccessChange | null;
}

/**
 * The allowlist (spec 037-user-ids): only active users are found by email; the list shows active users unless asked
 * for the deactivated ones too (issue #117). Removing a user deactivates the
 * row, keeping their id; adding the email of a removed user reactivates that row and id.
 */
export interface UsersService {
  /** By email; `active` (the default), `deactivated` or `all`. */
  list: (status?: UserListStatus) => Promise<User[]>;
  get: (email: string) => Promise<User>;
  create: (input: CreateUserInput, by: Actor) => Promise<SavedUser>;
  update: (email: string, input: UpdateUserInput, by: Actor) => Promise<SavedUser>;
  /** The id of the user removed, and the access it took away. */
  remove: (email: string, by: Actor) => Promise<{ id: string; access: AccessChange }>;
}

export interface UsersServiceDeps {
  repository: UsersRepository;
  /** Supplied by the manifests feature. */
  manifestExists: (id: string) => Promise<boolean>;
  /** Supplied by the languages feature: whether the CMS has a language with this code. */
  languageExists: (code: string) => Promise<boolean>;
  /**
   * REVIEWERS_ENABLED (Git Issue #61): whether anyone may be given a reviewer role here. Default: false. What is stored
   * stays: a reviewer from before it was switched off keeps their reads, and can be changed to staff or removed.
   */
  reviewersEnabled?: boolean;
  /** Auto-add target for new users who do not name one (the all-development manifest). */
  defaultAutoAddManifest?: () => Promise<string | null>;
  /**
   * Deletes what a user signs in or calls with (their tokens and sessions). Runs after a user is deactivated, and again
   * after a removed user is reactivated, to tidy what is left from before (it is refused anyway, research R6).
   */
  onRemoved?: (email: string) => Promise<void>;
  /**
   * Deletes the user's MCP tokens when they become a reviewer or stop being one (Git Issue #61): a reviewer's token is
   * refused, but would work again once they are staff. A connector grant names a token, so without it the grant is
   * refused and expires. Default: nothing to do.
   */
  deleteTokens?: (email: string) => Promise<void>;
  /**
   * A removal's, a re-add's or a new reviewer's clean-up failed; the change still succeeds (the leftovers are refused).
   * Default: ignored.
   */
  onCleanupFailed?: (email: string, error: unknown) => void;
  now?: () => Date;
  /** A new user's id (a UUID). */
  generateId?: () => string;
}

const toUser = (row: UserRecord): User => ({
  id: row.id,
  email: row.email,
  role: row.role,
  note: row.note,
  addedBy: row.addedBy,
  autoAddManifest: row.autoAddManifest,
  reviewLanguages: row.reviewLanguages ?? [],
  createdAt: row.createdAt.toISOString(),
  status: isActive(row) ? 'active' : 'deactivated',
  deactivatedAt: row.deactivatedAt?.toISOString() ?? null,
});

const accessOf = ({ role, reviewLanguages }: UserRecord): UserAccess => ({ role, reviewLanguages: reviewLanguages ?? [] });

/** What a change did to a person's access; their languages in another order are the same access. */
const accessChanged = ({ before, after }: UserUpdate): AccessChange | null => {
  const had = accessOf(before);
  const has = accessOf(after);
  return had.role === has.role && sameLanguages(had.reviewLanguages, has.reviewLanguages) ? null : { before: had, after: has };
};

const listed: Record<UserListStatus, (row: UserRecord) => boolean> = {
  active: isActive,
  deactivated: (row) => !isActive(row),
  all: () => true,
};

export function createUsersService({
  repository,
  manifestExists,
  languageExists,
  reviewersEnabled = false,
  defaultAutoAddManifest = () => Promise.resolve(null),
  onRemoved = () => Promise.resolve(),
  deleteTokens = () => Promise.resolve(),
  onCleanupFailed = () => undefined,
  now = () => new Date(),
  generateId = randomUUID,
}: UsersServiceDeps): UsersService {
  const assertManifest = async (id: string | null | undefined): Promise<void> => {
    if (id && !(await manifestExists(id))) throw new BadRequestError(`Unknown manifest ${id}`);
  };

  /** Refuses to give a reviewer anything while reviewer accounts are switched off (Git Issue #61). */
  const assertReviewersEnabled = (): void => {
    if (!reviewersEnabled) throw new BadRequestError('Reviewer accounts are not switched on in this environment');
  };

  /**
   * What is stored for a role (Git Issue #61): a reviewer's list (empty when none was given, so they see nothing yet),
   * null for staff, who may not be given one.
   */
  const reviewLanguagesFor = async (role: Role, given: readonly string[] | undefined): Promise<string[] | null> => {
    if (!isReviewer(role)) {
      if (given !== undefined && given.length > 0) throw new BadRequestError('Only a reviewer has review languages');
      return null;
    }
    for (const code of given ?? []) {
      if (!(await languageExists(code))) throw new BadRequestError(`Unknown language "${code}"`);
    }
    return [...(given ?? [])];
  };

  /** A language that was there when `reviewLanguagesFor` looked was deleted before the write, which wrote nothing. */
  const assertLanguagesStayed = <T>(row: T | typeof NO_LANGUAGE): T => {
    if (row === NO_LANGUAGE) throw new BadRequestError('Unknown language: one of the languages chosen was just deleted');
    return row;
  };

  /** The admin making the change was demoted or removed meanwhile, or nobody would be left to manage users. */
  const assertAdminsStayed = <T>(row: T | typeof NO_ADMIN): T => {
    if (row === NO_ADMIN) throw new ConflictError('The admins were changed by someone else at the same moment; reload and try again');
    return row;
  };

  const roleChanged = (email: string): ConflictError =>
    new ConflictError(`The role of ${email} was changed by someone else; reload and try again`);

  /** Refuses a change made on a page that showed another role, or other languages, than the user has now. */
  const assertAsSeen = (row: UserRecord, { expectedRole, expectedReviewLanguages }: UpdateUserInput): void => {
    if (expectedRole !== undefined && expectedRole !== row.role) throw roleChanged(row.email);
    if (expectedReviewLanguages !== undefined && !sameLanguages(expectedReviewLanguages, row.reviewLanguages ?? [])) {
      throw new ConflictError(`The languages of ${row.email} were changed by someone else; reload and try again`);
    }
  };

  const requireUser = async (email: string): Promise<UserRecord> => {
    const row = await repository.findByEmail(email);
    if (!row || !isActive(row)) throw new NotFoundError(`User ${email} not found`);
    return row;
  };

  /** Deletes what is left of a user's tokens and sessions. Only tidying (they are refused): a failure is reported. */
  const tidy = (email: string): Promise<void> =>
    onRemoved(email).catch((error: unknown) => {
      onCleanupFailed(email, error);
    });

  /**
   * The email is taken: a removed user comes back on the same row and id (spec 037-user-ids); an active one answers
   * undefined (a conflict). The conditional write picks one winner among concurrent re-adds, and only the winner then
   * deletes the tokens and sessions left from before (tidying: anything older than the new entry is refused anyway,
   * research R6), so a losing request never signs out the user the winner brought back.
   */
  const reactivate = async (email: string, entry: Reactivation, by: Actor): Promise<UserRecord | undefined> => {
    const row = assertLanguagesStayed(assertAdminsStayed(await repository.reactivate(email, entry, by.id)));
    // Only tidying: a 500 here would hide that the user is back, and turn the admin's retry into a 409.
    if (row) await tidy(email);
    return row;
  };

  return {
    list: async (status = 'active') => (await repository.findAll()).filter(listed[status]).map(toUser),

    get: async (email) => toUser(await requireUser(email)),

    create: async (input, by) => {
      if (isReviewer(input.role)) assertReviewersEnabled();
      const autoAddManifest =
        input.autoAddManifest === undefined ? await defaultAutoAddManifest() : input.autoAddManifest;
      await assertManifest(autoAddManifest);
      const reviewLanguages = await reviewLanguagesFor(input.role, input.reviewLanguages);
      const entry = { role: input.role, note: input.note, autoAddManifest, reviewLanguages, addedBy: by.email, createdAt: now() };
      const added = await repository.insert({ ...entry, id: generateId(), email: input.email, deactivatedAt: null, deactivatedBy: null }, by.id);
      const row = assertLanguagesStayed(assertAdminsStayed(added)) ?? (await reactivate(input.email, entry, by));
      if (!row) throw new ConflictError(`${input.email} is already allowlisted`);
      // Someone new, or removed until now: they had no access.
      return { user: toUser(row), access: { before: null, after: accessOf(row) } };
    },

    update: async (email, input, by) => {
      const current = await requireUser(email);
      // Admins cannot demote themselves; the repository refuses two who demote each other at once.
      if (email === by.email && input.role !== undefined && input.role !== 'admin') {
        throw new BadRequestError('You cannot change your own admin role');
      }
      assertAsSeen(current, input);
      // A reviewer role, or another language for a reviewer; taking either away is always allowed.
      const role = input.role ?? current.role;
      const held = current.reviewLanguages ?? [];
      const adds = role !== current.role || (input.reviewLanguages ?? []).some((code) => !held.includes(code));
      if (isReviewer(role) && adds) assertReviewersEnabled();
      await assertManifest(input.autoAddManifest);
      const patch: UserPatch = {};
      if (input.role !== undefined) patch.role = input.role;
      if (input.note !== undefined) patch.note = input.note;
      if (input.autoAddManifest !== undefined) patch.autoAddManifest = input.autoAddManifest;
      if (input.role !== undefined || input.reviewLanguages !== undefined) {
        // A reviewer whose request names no languages keeps theirs: they are left out of the write, so what a language
        // delete takes away meanwhile stays away. Only a reviewer's: an older image may have left a list on staff.
        const keeps =
          isReviewer(current.role) && isReviewer(role) && input.reviewLanguages === undefined && current.reviewLanguages !== null;
        if (!keeps) patch.reviewLanguages = await reviewLanguagesFor(role, input.reviewLanguages);
      }
      // The role and the languages were decided on the role read above, so they are written only on that role.
      const wasReviewer = isReviewer(current.role);
      const becomes = isReviewer(role);
      // Back to staff: what a failed clean-up left would work again, so it goes first, and a failure stops the change.
      if (wasReviewer && !becomes) await deleteTokens(email);
      const onRole = patch.role !== undefined || patch.reviewLanguages !== undefined || input.expectedRole !== undefined;
      const written = assertLanguagesStayed(
        assertAdminsStayed(
          await repository.update(email, patch, { role: onRole ? current.role : undefined, reviewLanguages: input.expectedReviewLanguages }, by.id),
        ),
      );
      if (!written) {
        assertAsSeen(await requireUser(email), input);
        throw roleChanged(email);
      }
      if (!wasReviewer && becomes) {
        await deleteTokens(email).catch((error: unknown) => {
          onCleanupFailed(email, error);
        });
      }
      return { user: toUser(written.after), access: accessChanged(written) };
    },

    remove: async (email, by) => {
      if (email === by.email) throw new BadRequestError('You cannot remove yourself from the allowlist');
      await requireUser(email);
      // The row stays, deactivated, so the user's id keeps resolving (spec 037-user-ids). Deactivating first refuses
      // every credential at once and stops new sign-ins and tokens; what is left is then deleted. Should that fail, the
      // leftovers stay refused (and older than any later re-add's entry), and a re-add tidies them after reactivating.
      const removed = assertAdminsStayed(await repository.deactivate(email, { at: now(), by: by.id }));
      if (!removed) throw new NotFoundError(`User ${email} not found`);
      // Only tidying, as on a re-add: a 500 here would hide that the user is removed, and turn the retry into a 404.
      await tidy(email);
      return { id: removed.id, access: { before: accessOf(removed), after: null } };
    },
  };
}
