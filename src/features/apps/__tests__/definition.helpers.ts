// Test helpers for definition scenarios (not a step file: Jest only runs *.steps.ts).
import { definitionSchema, type Definition } from '../apps.definition';

/** `{{N characters}}` → N "x"; `"{{N values}}"` → a JSON array of N distinct strings. */
export const expandPlaceholders = (text: string): string =>
  text
    .replace(/"\{\{(\d+) values\}\}"/g, (_m, n: string) => JSON.stringify(Array.from({ length: Number(n) }, (_, i) => `v${String(i)}`)))
    .replace(/\{\{(\d+) characters\}\}/g, (_m, n: string) => 'x'.repeat(Number(n)));

/** A `cms-definition/1` document with an object root holding `fields`. */
export const definitionDocument = (
  fields: unknown[],
  definitions: Record<string, unknown> = {},
  schemaVersion = '1.0.0',
): Record<string, unknown> => ({ format: 'cms-definition/1', schemaVersion, root: { type: 'object', fields }, definitions });

/** Parses a definition document, failing the step with Zod's issues when it does not parse. */
export const parseDefinition = (input: unknown): Definition => {
  const result = definitionSchema.safeParse(input);
  if (!result.success) throw new Error(`The definition does not parse: ${JSON.stringify(result.error.issues)}`);
  return result.data;
};

/** `""` → []; else the comma-separated items. */
export const listOf = (text: string): string[] => (text === '' ? [] : text.split(', '));
