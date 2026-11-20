import type { V2Issue } from '@/features/v2-format';

/**
 * A v2 file that would break the format, or a snapshot it cannot be generated from (spec 031 FR-006, FR-007). Names the
 * bucket path and every issue (JSON Pointer + message). Not an HTTP error: the publisher maps it.
 */
export class V2GenerateError extends Error {
  constructor(
    readonly file: string,
    readonly issues: readonly V2Issue[],
  ) {
    super(`Invalid v2 file ${file}: ${issues.map((issue) => `${issue.path} ${issue.message}`).join('; ')}`);
    this.name = 'V2GenerateError';
  }
}
