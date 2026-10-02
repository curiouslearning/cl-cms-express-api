import { z } from 'zod';
import { JOB_KINDS } from './publishing.types';

export const jobIdParamsSchema = z.object({ id: z.uuid() });

export const startJobSchema = z.object({ kind: z.enum(JOB_KINDS) });

export type StartJobInput = z.infer<typeof startJobSchema>;
