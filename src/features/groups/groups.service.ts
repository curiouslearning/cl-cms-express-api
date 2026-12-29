import type { GameManifestPurpose, GameManifestState } from '@/features/game-manifests';
import { CodedConflictError, NotFoundError, UnprocessableEntityError } from '@/shared/http/errors';
import { byLanguage, manifestGone, type GroupFilter, type GroupManifestRecord, type GroupRecord, type GroupsRepository, type StoredGroup } from './groups.repository';
import type { Group, GroupManifest } from './groups.types';
import type { CreateGroupInput, UpdateGroupInput } from './groups.validation';

/** What a group shows of a manifest it lists. */
export interface ListedManifest {
  id: string;
  langCode: string;
  name: string;
  purpose: GameManifestPurpose;
  state: GameManifestState;
  version: number;
}

export interface GroupsDeps {
  repository: GroupsRepository;
  /** The manifests with these ids, as they are now; an unknown id is left out. */
  manifests: (ids: readonly string[]) => Promise<ListedManifest[]>;
  now?: () => Date;
  newId?: () => string;
}

/** A change's answer: the group after it, and what the audit log needs to know about it. */
export interface GroupChange {
  group: Group;
  /** False when the group already was what was asked: nothing was stored and the version is the same. */
  stored: boolean;
  /** The manifest this one took the place of. */
  replaced?: string | undefined;
}

export interface GroupsService {
  list: (filter: GroupFilter) => Promise<Group[]>;
  get: (id: string) => Promise<Group>;
  create: (input: CreateGroupInput, by: string) => Promise<Group>;
  /** Renames, describes, closes or reopens a group; a closed one takes no other change. */
  update: (id: string, input: UpdateGroupInput, by: string) => Promise<GroupChange>;
  /** Gives the group a manifest for the manifest's language, in place of the one it had. */
  give: (id: string, manifestId: string, expectedVersion: number | undefined, by: string) => Promise<GroupChange>;
  take: (id: string, manifestId: string, expectedVersion: number | undefined, by: string) => Promise<GroupChange>;
}

/** Groups (R-64, Git Issue #65): named audiences and the manifest each gets per language. Nothing published reads them. */
export function createGroupsService({ repository, manifests, now = () => new Date(), newId = () => crypto.randomUUID() }: GroupsDeps): GroupsService {
  const toGroups = async (stored: readonly StoredGroup[]): Promise<Group[]> => {
    const ids = [...new Set(stored.flatMap((item) => item.manifests.map(({ manifestId }) => manifestId)))];
    const byId = new Map((ids.length === 0 ? [] : await manifests(ids)).map((manifest) => [manifest.id, manifest]));
    // A manifest that went with its language between the two reads is left out.
    const listed = ({ langCode, manifestId, givenAt, givenBy }: GroupManifestRecord): GroupManifest[] => {
      const manifest = byId.get(manifestId);
      if (!manifest) return [];
      const { name, purpose, state, version } = manifest;
      return [{ langCode, manifestId, name, purpose, state, version, givenAt: givenAt.toISOString(), givenBy }];
    };
    return stored.map(({ group: { createdAt, createdBy, updatedAt, updatedBy, ...group }, manifests: rows }) => ({
      ...group,
      manifests: rows.flatMap(listed),
      createdAt: createdAt.toISOString(),
      createdBy,
      updatedAt: updatedAt.toISOString(),
      updatedBy,
    }));
  };

  const toGroup = async (stored: StoredGroup): Promise<Group> => {
    const [group] = await toGroups([stored]);
    if (!group) throw new Error('A stored group has no view');
    return group;
  };

  /** One change of a group: `apply` answers its next state, or nothing when the group already is what was asked. */
  const change = async (
    id: string,
    expectedVersion: number | undefined,
    by: string,
    apply: (current: StoredGroup, at: Date) => StoredGroup | undefined,
  ): Promise<{ group: Group; stored: boolean }> => {
    let stored = false;
    const after = await repository.write(id, (current) => {
      const { version } = current.group;
      if (expectedVersion !== undefined && expectedVersion !== version) {
        throw new CodedConflictError('GROUP_CHANGED', `The group is at version ${String(version)}; reload it and try again`, { version });
      }
      const at = now();
      const next = apply(current, at);
      if (!next) return undefined;
      if (current.group.status === 'closed' && next.group.status === 'closed') {
        throw new CodedConflictError('GROUP_CLOSED', 'The group is closed. Reopen it to change it');
      }
      stored = true;
      return { ...next, group: { ...next.group, version: version + 1, updatedAt: at, updatedBy: by } };
    });
    if (!after) throw new NotFoundError(`Group "${id}" not found`);
    return { group: await toGroup(after), stored };
  };

  return {
    list: async (filter) => toGroups(await repository.findAll(filter)),

    get: async (id) => {
      const stored = await repository.findById(id);
      if (!stored) throw new NotFoundError(`Group "${id}" not found`);
      return toGroup(stored);
    },

    create: async ({ code, name, description = '' }, by) => {
      const at = now();
      const group: GroupRecord = { id: newId(), code, name, description, status: 'open', version: 1, createdAt: at, createdBy: by, updatedAt: at, updatedBy: by };
      const stored = await repository.insert(group);
      if (stored === 'code-taken') {
        throw new CodedConflictError('GROUP_CODE_TAKEN', `The code "${code}" belongs to another group, open or closed. A code is never used twice`);
      }
      return toGroup(stored);
    },

    update: (id, { name, description, status, expectedVersion }, by) =>
      change(id, expectedVersion, by, ({ group, manifests: rows }) => {
        const next = { ...group, name: name ?? group.name, description: description ?? group.description, status: status ?? group.status };
        return next.name === group.name && next.description === group.description && next.status === group.status ? undefined : { group: next, manifests: rows };
      }),

    give: async (id, manifestId, expectedVersion, by) => {
      const [manifest] = await manifests([manifestId]);
      if (!manifest) throw manifestGone(manifestId);
      if (manifest.purpose === 'language') {
        throw new UnprocessableEntityError('LANGUAGE_PURPOSE', 'A group gets normal content by listing nothing for the language. Give it a study, pilot or other manifest');
      }
      const { langCode } = manifest;
      let replaced: string | undefined;
      const { group, stored } = await change(id, expectedVersion, by, (current, at) => {
        replaced = current.manifests.find((row) => row.langCode === langCode)?.manifestId;
        if (replaced === manifestId) return undefined;
        const given: GroupManifestRecord = { groupId: id, langCode, manifestId, givenAt: at, givenBy: by };
        return { group: current.group, manifests: [...current.manifests.filter((row) => row.langCode !== langCode), given].sort(byLanguage) };
      });
      return { group, stored, replaced: stored ? replaced : undefined };
    },

    take: (id, manifestId, expectedVersion, by) =>
      change(id, expectedVersion, by, ({ group, manifests: rows }) => {
        const kept = rows.filter((row) => row.manifestId !== manifestId);
        if (kept.length === rows.length) throw new NotFoundError(`The group does not list the manifest "${manifestId}"`);
        return { group, manifests: kept };
      }),
  };
}
