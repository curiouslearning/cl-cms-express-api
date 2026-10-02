export interface SessionRecord {
  /** Opaque, unguessable id; only ever sent in the session cookie. */
  id: string;
  email: string;
  createdAt: Date;
}

/** Data-access port for signed-in browser sessions. */
export interface SessionsRepository {
  insert: (row: SessionRecord) => Promise<SessionRecord>;
  findById: (id: string) => Promise<SessionRecord | undefined>;
  deleteById: (id: string) => Promise<boolean>;
}
