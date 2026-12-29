import type { Response } from 'express';
import type { Role } from '@/shared/auth/auth';

/*
 * Git Issue #118: what a write's handler tells the audit log about its answer, through `res.locals`. A write that only
 * sometimes stores something (listed in the audit log's `RECORDED_WHEN_STORED`) marks an answer that stored nothing,
 * and a write may name records its path and `Location` do not (a stored draft's id), or say whose access it changed
 * from what to what (Git Issue #178).
 */
const NOTHING_STORED = 'auditNothingStored';
const STORED_RECORDS = 'auditStoredRecords';
const ACCESS_CHANGE = 'auditAccessChange';

/** What a person may do: their role, and the languages a reviewer covers (none for staff). */
export interface UserAccess {
  role: Role;
  reviewLanguages: string[];
}

/**
 * A change of a person's role or review languages, from the stored rows; `before` is null when they had no access,
 * `after` when they were removed.
 */
export interface AccessChange {
  before: UserAccess | null;
  after: UserAccess | null;
}

export const markNothingStored = (res: Response): void => {
  res.locals[NOTHING_STORED] = true;
};

export const nothingWasStored = (res: Response): boolean => res.locals[NOTHING_STORED] === true;

export const storedRecords = (res: Response): string[] => {
  const ids: unknown = res.locals[STORED_RECORDS];
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
};

export const addStoredRecords = (res: Response, ids: readonly string[]): void => {
  res.locals[STORED_RECORDS] = [...storedRecords(res), ...ids];
};

/** Null: the write changed nobody's role or review languages. */
export const markAccessChange = (res: Response, change: AccessChange | null): void => {
  res.locals[ACCESS_CHANGE] = change;
};

export const accessChange = (res: Response): AccessChange | null => (res.locals[ACCESS_CHANGE] as AccessChange | null | undefined) ?? null;
