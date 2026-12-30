// Groups (Git Issue #65): named audiences and the manifest each gets per language.
import type { Router } from 'express';
import { createGroupsRouter } from './groups.routes';
import { createGroupsService, type GroupsDeps } from './groups.service';

/** Composition root: the groups' routes over their service. */
export function groupsModule(deps: GroupsDeps): Router {
  return createGroupsRouter(createGroupsService(deps));
}

export { GROUP_STATUSES } from './groups.types';
export type { Group, GroupManifest, GroupStatus } from './groups.types';
export { groupManifestsTable, groupsTable } from './groups.schema';
export type { GroupFilter, GroupManifestRecord, GroupRecord, GroupsRepository, StoredGroup } from './groups.repository';
export { createMockGroupsRepository } from './groups.repository.mock';
export { createPostgresGroupsRepository, deleteGroupManifestsOfLanguage, groupsListingIn } from './groups.repository.postgres';
