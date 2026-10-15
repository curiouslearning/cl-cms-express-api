import { timestamp } from 'drizzle-orm/pg-core';

/**
 * A date column: `timestamp(3) with time zone`, read and written as a JavaScript `Date` (a UTC instant to the
 * millisecond, exactly what the mock repositories hold). Spec 008, research R3.
 */
export const instant = (name: string) => timestamp(name, { withTimezone: true, precision: 3, mode: 'date' });
