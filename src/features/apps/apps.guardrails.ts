// Depth guardrails of schema definitions (contract §3.1, §3.2; research R7): nesting depth per use of each container,
// nested lists of objects, and definition cycles.
import {
  childPointer,
  definitionPointer,
  localRefName,
  problem,
  resolveRef,
  type Definition,
  type DefinitionNode,
  type Problem,
} from './apps.definition';

/** A container at this depth or deeper is warned about. */
export const DEPTH_WARNING = 4;
/** The deepest container a definition may have. */
export const DEPTH_LIMIT = 8;
/**
 * Most nodes the analysis visits with every definition expanded where it is used. A definition of at most 5,000 nodes
 * can still expand exponentially (a definition used many times by another, and so on); past this budget the walk
 * stops with `TOO_LARGE`, so a check never runs away.
 */
export const EXPANSION_LIMIT = 100_000;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Whether a raw subschema is a container (contract §3.1). */
const isRawContainer = (schema: Record<string, unknown>): boolean =>
  schema['type'] === 'object' ||
  schema['type'] === 'array' ||
  'properties' in schema ||
  'items' in schema ||
  'prefixItems' in schema ||
  'patternProperties' in schema ||
  isRecord(schema['additionalProperties']);

/**
 * Depth, nested-list and cycle problems in pre-order: a node's own problems (`NESTING_DEEP` first), then its
 * children's; definitions are measured where they are used, so one definition can give problems at several paths.
 */
export function analyseDepth(definition: Definition, limit = EXPANSION_LIMIT): Problem[] {
  const out: Problem[] = [];
  let visits = 0;
  let exhausted = false;

  const level = (depth: number, path: string, at: string): void => {
    if (depth >= DEPTH_WARNING) {
      out.push(
        problem('NESTING_DEEP', 'warning', `Nested ${String(depth)} levels deep: forms this deep are hard to fill in`, { path, at, depth }),
      );
    }
    if (depth > DEPTH_LIMIT) {
      out.push(
        problem('DEPTH_EXCEEDED', 'error', `Nested ${String(depth)} levels deep: at most ${String(DEPTH_LIMIT)} levels are allowed`, {
          path,
          at,
          depth,
        }),
      );
    }
  };

  /** Follows a named definition at the place of use, unless it closes a cycle (reported at the use). */
  const follow = (name: string, path: string, at: string, stack: readonly string[], walk: (target: DefinitionNode, targetAt: string, next: readonly string[]) => void): void => {
    const target = definition.definitions[name];
    // An unknown name is DEFINITION_UNKNOWN (structure).
    if (target === undefined) return;
    if (stack.includes(name)) {
      const cycle = [...stack.slice(stack.indexOf(name)), name].join(' → ');
      out.push(problem('DEFINITION_CYCLE', 'error', `The definition "${name}" uses itself (${cycle}): its depth would be unbounded`, { path, at }));
      return;
    }
    walk(target, definitionPointer(name), [...stack, name]);
  };

  const isObjectList = (items: DefinitionNode): boolean => {
    const target = resolveRef(definition, items);
    return target?.type === 'object' || target?.type === 'map';
  };

  const raw = (schema: unknown, parentDepth: number, path: string, at: string, stack: readonly string[]): void => {
    if (!isRecord(schema)) return;
    const name = localRefName(schema['$ref']);
    if (name !== undefined) {
      follow(name, path, at, stack, (target, targetAt, next) => {
        node(target, parentDepth, path, targetAt, false, next);
      });
    }
    for (const keyword of ['anyOf', 'oneOf', 'allOf'] as const) {
      const branches = schema[keyword];
      if (Array.isArray(branches)) {
        branches.forEach((branch, i) => {
          raw(branch, parentDepth, path, `${at}/${keyword}/${String(i)}`, stack);
        });
      }
    }
    if (!isRawContainer(schema)) return;
    const depth = parentDepth + 1;
    level(depth, path, at);
    const properties = schema['properties'];
    if (isRecord(properties)) {
      for (const [key, value] of Object.entries(properties)) {
        raw(value, depth, childPointer(path, key), childPointer(`${at}/properties`, key), stack);
      }
    }
    const patternProperties = schema['patternProperties'];
    if (isRecord(patternProperties)) {
      for (const [key, value] of Object.entries(patternProperties)) {
        raw(value, depth, childPointer(path, '{}'), childPointer(`${at}/patternProperties`, key), stack);
      }
    }
    if (isRecord(schema['additionalProperties'])) {
      raw(schema['additionalProperties'], depth, childPointer(path, '{}'), `${at}/additionalProperties`, stack);
    }
    const prefixItems = schema['prefixItems'];
    if (Array.isArray(prefixItems)) {
      prefixItems.forEach((item, i) => {
        raw(item, depth, childPointer(path, '[]'), `${at}/prefixItems/${String(i)}`, stack);
      });
    }
    if (isRecord(schema['items'])) raw(schema['items'], depth, childPointer(path, '[]'), `${at}/items`, stack);
  };

  function node(current: DefinitionNode, parentDepth: number, path: string, at: string, inObjectList: boolean, stack: readonly string[]): void {
    if (exhausted) return;
    visits += 1;
    if (visits > limit) {
      exhausted = true;
      out.push(
        problem(
          'TOO_LARGE',
          'error',
          `With its definitions expanded where they are used, the definition has more than ${String(limit)} nodes`,
        ),
      );
      return;
    }
    switch (current.type) {
      case 'ref':
        follow(current.definition, path, at, stack, (target, targetAt, next) => {
          node(target, parentDepth, path, targetAt, inObjectList, next);
        });
        return;
      case 'object':
      case 'map': {
        const depth = parentDepth + 1;
        level(depth, path, at);
        current.fields.forEach((f, i) => {
          node(f.node, depth, childPointer(path, f.key), `${at}/fields/${String(i)}/node`, inObjectList, stack);
        });
        if (current.type === 'map') node(current.values, depth, childPointer(path, '{}'), `${at}/values`, inObjectList, stack);
        return;
      }
      case 'array': {
        const depth = parentDepth + 1;
        level(depth, path, at);
        const objectList = isObjectList(current.items);
        if (objectList && inObjectList) {
          out.push(
            problem(
              'NESTED_OBJECT_LISTS',
              'strong-warning',
              'A list of objects inside another list of objects: the content form renders it slowly',
              { path, at, depth },
            ),
          );
        }
        node(current.items, depth, childPointer(path, '[]'), `${at}/items`, inObjectList || objectList, stack);
        return;
      }
      case 'raw':
        raw(current.schema, parentDepth, path, `${at}/schema`, stack);
        return;
      default:
        // Primitives, enums, unions and references are leaves.
        return;
    }
  }

  // The root is depth 1.
  node(definition.root, 0, '', '/root', false, []);
  return out;
}
