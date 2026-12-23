import type { Response } from 'express';

/*
 * Git Issue #118: what a write's handler tells the audit log about its answer, through `res.locals`. A write that only
 * sometimes stores something (listed in the audit log's `RECORDED_WHEN_STORED`) marks an answer that stored nothing,
 * and a write may name records its path and `Location` do not (a stored draft's id).
 */
const NOTHING_STORED = 'auditNothingStored';
const STORED_RECORDS = 'auditStoredRecords';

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
