import type { GameManifestPurpose, GameManifestState } from '@/features/game-manifests';

/** An open group can change and will get its content once slice 2 publishes it; a closed one only reopens. */
export const GROUP_STATUSES = ['open', 'closed'] as const;
export type GroupStatus = (typeof GROUP_STATUSES)[number];

/** A manifest a group gets for one language; name, purpose, state and version are the manifest's now. */
export interface GroupManifest {
  langCode: string;
  manifestId: string;
  name: string;
  purpose: GameManifestPurpose;
  state: GameManifestState;
  version: number;
  givenAt: string;
  givenBy: string;
}

/** A group (contracts/rest-api.md): who gets which manifest. It never says who is in it (R-43). */
export interface Group {
  id: string;
  /** Permanent: the text a phone will hold. */
  code: string;
  name: string;
  description: string;
  status: GroupStatus;
  version: number;
  /** By language code; at most one per language. */
  manifests: GroupManifest[];
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}
