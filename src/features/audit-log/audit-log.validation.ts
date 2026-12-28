import { z } from 'zod';
import { AUDIT_RECORD_TYPES } from './audit-log.record-types';
import { AUDIT_KINDS } from './audit-log.types';

const dateTime = z.iso.datetime({ offset: true }).transform((value) => new Date(value));

/** `GET /api/audit-log`: paging like the revisions list; `kind`; `from` (inclusive) and `to` (exclusive); `record` (#118); `actor` and `recordType` (#171). */
export const auditLogQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(200).default(50),
    offset: z.coerce.number().int().min(0).max(2_147_483_647).default(0),
    kind: z.enum(AUDIT_KINDS).optional(),
    from: dateTime.optional(),
    to: dateTime.optional(),
    /** A record's id: the entries whose records include it. */
    record: z.string().min(1).max(200).optional(),
    /** A person's user id: the entries of what they did, signed in or through a token of theirs. */
    actor: z.string().min(1).max(200).optional(),
    recordType: z.enum(AUDIT_RECORD_TYPES).optional(),
  })
  .refine(({ from, to }) => from === undefined || to === undefined || from <= to, { message: 'from must not be after to', path: ['from'] });
export type AuditLogQuery = z.infer<typeof auditLogQuerySchema>;
