import { randomUUID } from 'node:crypto';
import type { CurrentUser } from '@/shared/auth/auth';
import { BadRequestError, ConflictError, NotFoundError } from '@/shared/http/errors';
import { isActive, type UserPatch, type UserRecord, type UsersRepository } from './users.repository';
import type { User } from './users.types';
import type { CreateUserInput, UpdateUserInput } from './users.validation';

/** The admin making the change. */
export type Actor = Pick<CurrentUser, 'id' | 'email'>;

/**
 * The allowlist (spec 037-user-ids): only active users are listed or found by email. Removing a user deactivates the
 * row, keeping their id; adding the email of a removed user reactivates that row and id.
 */
export interface UsersService {
  list: () => Promise<User[]>;
  get: (email: string) => Promise<User>;
  create: (input: CreateUserInput, by: Actor) => Promise<User>;
  update: (email: string, input: UpdateUserInput, by: Actor) => Promise<User>;
  remove: (email: string, by: Actor) => Promise<void>;
}

export interface UsersServiceDeps {
  repository: UsersRepository;
  /** Supplied by the manifests feature. */
  manifestExists: (id: string) => Promise<boolean>;
  /** Auto-add target for new users who do not name one (the all-development manifest). */
  defaultAutoAddManifest?: () => Promise<string | null>;
  /** Runs before a user is deactivated, e.g. to remove their tokens. */
  onRemoved?: (email: string) => Promise<void>;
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
  createdAt: row.createdAt.toISOString(),
});

export function createUsersService({
  repository,
  manifestExists,
  defaultAutoAddManifest = () => Promise.resolve(null),
  onRemoved = () => Promise.resolve(),
  now = () => new Date(),
  generateId = randomUUID,
}: UsersServiceDeps): UsersService {
  const assertManifest = async (id: string | null | undefined): Promise<void> => {
    if (id && !(await manifestExists(id))) throw new BadRequestError(`Unknown manifest ${id}`);
  };

  const requireUser = async (email: string): Promise<UserRecord> => {
    const row = await repository.findByEmail(email);
    if (!row || !isActive(row)) throw new NotFoundError(`User ${email} not found`);
    return row;
  };

  return {
    list: async () => (await repository.findAll()).filter(isActive).map(toUser),

    get: async (email) => toUser(await requireUser(email)),

    create: async (input, by) => {
      const autoAddManifest =
        input.autoAddManifest === undefined ? await defaultAutoAddManifest() : input.autoAddManifest;
      await assertManifest(autoAddManifest);
      const entry = { role: input.role, note: input.note, autoAddManifest, addedBy: by.email, createdAt: now() };
      const row =
        (await repository.insert({ ...entry, id: generateId(), email: input.email, deactivatedAt: null, deactivatedBy: null })) ??
        // The email is taken: a removed user comes back on the same row and id (spec 037-user-ids), an active one conflicts.
        (await repository.reactivate(input.email, entry));
      if (!row) throw new ConflictError(`${input.email} is already allowlisted`);
      return toUser(row);
    },

    update: async (email, input, by) => {
      await requireUser(email);
      // Admins cannot demote themselves: it would lock the last admin out of user management.
      if (email === by.email && input.role !== undefined && input.role !== 'admin') {
        throw new BadRequestError('You cannot change your own admin role');
      }
      await assertManifest(input.autoAddManifest);
      const patch: UserPatch = {};
      if (input.role !== undefined) patch.role = input.role;
      if (input.note !== undefined) patch.note = input.note;
      if (input.autoAddManifest !== undefined) patch.autoAddManifest = input.autoAddManifest;
      const row = await repository.update(email, patch);
      if (!row) throw new NotFoundError(`User ${email} not found`);
      return toUser(row);
    },

    remove: async (email, by) => {
      if (email === by.email) throw new BadRequestError('You cannot remove yourself from the allowlist');
      await requireUser(email);
      // Tokens go first: a failure in between leaves fewer tokens, never live tokens of a removed user.
      await onRemoved(email);
      // The row stays, deactivated, so the user's id keeps resolving (spec 037-user-ids).
      if (!(await repository.deactivate(email, { at: now(), by: by.id }))) throw new NotFoundError(`User ${email} not found`);
    },
  };
}
