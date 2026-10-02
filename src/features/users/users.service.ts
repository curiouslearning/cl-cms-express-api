import { ADMIN_ROLES, EDITOR_ROLES, hasRole, type CurrentUser } from '@/shared/auth/auth';
import { BadRequestError, ConflictError, NotFoundError } from '@/shared/http/errors';
import type { UserPatch, UserRecord, UsersRepository } from './users.repository';
import type { Me, User } from './users.types';
import type { CreateUserInput, UpdateUserInput } from './users.validation';

export interface UsersService {
  me: (user: CurrentUser) => Me;
  list: () => Promise<User[]>;
  get: (email: string) => Promise<User>;
  create: (input: CreateUserInput, by: string) => Promise<User>;
  update: (email: string, input: UpdateUserInput, by: string) => Promise<User>;
  remove: (email: string, by: string) => Promise<void>;
}

export interface UsersServiceDeps {
  repository: UsersRepository;
  /** Supplied by the manifests feature. */
  manifestExists: (id: string) => Promise<boolean>;
  now?: () => Date;
}

const toUser = (row: UserRecord): User => ({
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
  now = () => new Date(),
}: UsersServiceDeps): UsersService {
  const assertManifest = async (id: string | null | undefined): Promise<void> => {
    if (id && !(await manifestExists(id))) throw new BadRequestError(`Unknown manifest ${id}`);
  };

  const requireUser = async (email: string): Promise<UserRecord> => {
    const row = await repository.findByEmail(email);
    if (!row) throw new NotFoundError(`User ${email} not found`);
    return row;
  };

  return {
    me: (user) => ({
      email: user.email,
      role: user.role,
      permissions: {
        canUpload: true,
        canEdit: hasRole(user, EDITOR_ROLES),
        canManageUsers: hasRole(user, ADMIN_ROLES),
      },
    }),

    list: async () => (await repository.findAll()).map(toUser),

    get: async (email) => toUser(await requireUser(email)),

    create: async (input, by) => {
      await assertManifest(input.autoAddManifest);
      const row = await repository.insert({ ...input, addedBy: by, createdAt: now() });
      if (!row) throw new ConflictError(`${input.email} is already allowlisted`);
      return toUser(row);
    },

    update: async (email, input, by) => {
      await requireUser(email);
      // Admins cannot demote themselves: it would lock the last admin out of user management.
      if (email === by && input.role !== undefined && input.role !== 'admin') {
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
      if (email === by) throw new BadRequestError('You cannot remove yourself from the allowlist');
      if (!(await repository.deleteByEmail(email))) throw new NotFoundError(`User ${email} not found`);
    },
  };
}
