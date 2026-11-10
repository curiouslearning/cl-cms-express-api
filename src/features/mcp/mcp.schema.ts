import { z, type ZodType } from 'zod';

export type JsonSchema = Record<string, unknown>;

const isObject = (value: unknown): value is JsonSchema => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The branches of a top-level `anyOf` / `oneOf` (a union or discriminated union), or undefined. */
const branchesOf = (schema: JsonSchema): JsonSchema[] | undefined => {
  const list = schema['oneOf'] ?? schema['anyOf'];
  return Array.isArray(list) && list.every(isObject) ? list : undefined;
};

/**
 * Zod schema -> the JSON Schema an MCP client reads. `input` describes what a caller sends (so a `.transform` or
 * `z.coerce` field converts), `output` what the handler returns. Throws when Zod cannot convert the schema. MCP
 * requires a top-level `type: "object"`; a union of objects (for example a discriminated union on `type`) has none
 * of its own, so it is added when every branch is an object.
 */
export function toJsonSchema(schema: ZodType, io: 'input' | 'output'): JsonSchema {
  const converted: JsonSchema = { ...z.toJSONSchema(schema, { io }) };
  if (converted['type'] === 'object') return converted;
  const branches = branchesOf(converted);
  if (converted['type'] === undefined && branches?.every((branch) => branch['type'] === 'object') === true) {
    return { type: 'object', ...converted };
  }
  const type = converted['type'];
  throw new Error(`the ${io} schema must describe an object (got ${typeof type === 'string' ? type : 'no top-level type'})`);
}
