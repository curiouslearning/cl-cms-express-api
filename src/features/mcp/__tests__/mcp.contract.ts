import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type { RegisteredTool } from '../index';

export const root = path.resolve(__dirname, '../../../..');

/** What a catalogue entry in `docs/mcp-tools.md` must state about a tool. */
interface CatalogueEntry {
  requires?: string | undefined;
  annotations?: string | undefined;
}

const ENTRY_HEADING = /^### `([^`]+)`\s*$/gm;

/** `### \`name\`` sections with their `- **Requires**:` and `- **Annotations**:` lines. */
export function parseCatalogue(markdown: string): Map<string, CatalogueEntry> {
  const entries = new Map<string, CatalogueEntry>();
  const headings = [...markdown.matchAll(ENTRY_HEADING)];
  headings.forEach((heading, i) => {
    const body = markdown.slice(heading.index + heading[0].length, headings[i + 1]?.index ?? markdown.length);
    entries.set(heading[1] as string, {
      requires: /^- \*\*Requires\*\*: `(read|upload|edit|admin)`\s*$/m.exec(body)?.[1],
      annotations: /^- \*\*Annotations\*\*: (readOnly=(?:true|false), destructive=(?:true|false), idempotent=(?:true|false))\s*$/m.exec(body)?.[1],
    });
  });
  return entries;
}

export const annotationsLine = (tool: RegisteredTool): string =>
  `readOnly=${String(tool.annotations.readOnlyHint)}, destructive=${String(tool.annotations.destructiveHint)}, idempotent=${String(tool.annotations.idempotentHint)}`;

/** Every `@tool:<name>` tag in the given feature texts. */
export function toolTags(featureTexts: readonly string[]): Set<string> {
  return new Set(featureTexts.flatMap((text) => [...text.matchAll(/@tool:([a-z][a-z0-9_]*)/g)].map((m) => m[1] ?? '')));
}

/** The problems between registered tools, the catalogue and the tagged scenarios; empty when all agree. */
export function contractProblems(tools: readonly RegisteredTool[], catalogue: string, featureTexts: readonly string[]): string[] {
  const entries = parseCatalogue(catalogue);
  const tags = toolTags(featureTexts);
  const problems: string[] = [];
  for (const tool of tools) {
    const entry = entries.get(tool.name);
    if (!entry) problems.push(`${tool.name}: no entry in docs/mcp-tools.md`);
    else {
      if (entry.requires !== tool.requires) problems.push(`${tool.name}: catalogue requires ${entry.requires ?? '(missing)'}, tool requires ${tool.requires}`);
      if (entry.annotations !== annotationsLine(tool)) problems.push(`${tool.name}: catalogue annotations ${entry.annotations ?? '(missing)'} differ from ${annotationsLine(tool)}`);
    }
    if (!tags.has(tool.name)) problems.push(`${tool.name}: no scenario tagged @tool:${tool.name}`);
  }
  const registered = new Set(tools.map((t) => t.name));
  for (const name of entries.keys()) if (!registered.has(name)) problems.push(`${name}: catalogue entry without a registered tool`);
  return problems;
}

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });

// The text of every `*.mcp.feature` file under a `__tests__` folder of `src`.
export const readMcpFeatures = (): string[] =>
  walk(path.join(root, 'src'))
    .filter((file) => file.endsWith('.mcp.feature') && file.includes(`${path.sep}__tests__${path.sep}`))
    .map((file) => readFileSync(file, 'utf8'));

export const readCatalogue = (): string => readFileSync(path.join(root, 'docs/mcp-tools.md'), 'utf8');

/** The text under `## <heading>`, up to the next `## ` heading; undefined when the heading is missing. */
export function sectionOf(markdown: string, heading: string): string | undefined {
  const lines = markdown.split('\n');
  const start = lines.findIndex((line) => line.trim() === `## ${heading}`);
  if (start === -1) return undefined;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^## /.test(line));
  return (end === -1 ? rest : rest.slice(0, end)).join('\n');
}

/** The fenced code blocks of a text. */
export const codeBlocks = (text: string): string[] => [...text.matchAll(/```[a-z]*\n([\s\S]*?)```/g)].map((m) => m[1] ?? '');
