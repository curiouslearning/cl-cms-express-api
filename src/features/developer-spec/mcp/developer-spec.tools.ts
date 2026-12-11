import { z } from 'zod';
import { defineTool, withNextStep, type ToolModule } from '@/features/mcp';
import { unknownDocument } from '../developer-spec.documents';
import type { DeveloperSpec } from '../developer-spec.types';
import { documentIdSchema } from '../developer-spec.validation';

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true } as const;

const summaryOutput = z.object({
  id: z.string(),
  title: z.string(),
  version: z.string().describe('major.minor; changes with every edit of the document.'),
  updated: z.string().describe('YYYY-MM-DD: the date of the last edit.'),
  bytes: z.number().int().describe("Size of the document's Markdown in UTF-8 bytes."),
  url: z.string().describe('Absolute public URL of the Markdown: no credential needed, so people can open it too.'),
});

export const developerSpecGetInput = z
  .object({
    id: documentIdSchema.optional().describe('The document to read: "game-developer-spec" (the default), "asset-requirements" or "parent-app-contract".'),
  })
  .strict();

export const developerSpecGetOutput = summaryOutput.omit({ bytes: true }).extend({
  markdown: z.string().describe("The whole document as Markdown, its front matter (id, title, version, updated) included."),
  documents: z.array(summaryOutput).describe('Every document this tool can return, main spec first.'),
});

/**
 * The game developer spec tool (CLT-131): a spec document, whole, with its version and public URL. The text is Curious
 * Learning's own, reviewed in pull requests (not text an uploader typed), and is the same as the public REST read's.
 */
export function developerSpecTools(spec: DeveloperSpec): ToolModule {
  return {
    tools: [
      defineTool({
        name: 'developer_spec_get',
        title: 'Read the game developer spec',
        description:
          "Curious Learning's game developer specification: how to build, package, test, upload and get delivered a web game that runs offline in the Curious Reader app, with its content in this CMS (runtime rules, ZIP packaging, data reporting, the upload and Publish workflow, the MCP tools to use). Read it before building or uploading a game. Without id it returns the main spec; id \"asset-requirements\" returns the reference for asset-requirements.json; id \"parent-app-contract\" returns how the parent app reads the published Manifest v2 files, with sample files. Each answer has the document's version, its public URL (to cite or share; it needs no credential) and the whole Markdown, plus the list of documents.",
        inputSchema: developerSpecGetInput,
        outputSchema: developerSpecGetOutput,
        annotations: READ,
        requires: 'read',
        handler: (ctx, { id }) => {
          const document = id === undefined ? spec.main : spec.find(id);
          // The message already names every document id, so the generic "list the assets" hint would only mislead.
          if (!document) return Promise.reject(withNextStep(unknownDocument(spec, id ?? ''), null));
          const documents = spec.summaries(ctx.publicBase);
          const { title, version, updated, markdown } = document;
          const url = documents.find((summary) => summary.id === document.id)?.url ?? '';
          return Promise.resolve({ id: document.id, title, version, updated, url, markdown, documents });
        },
      }),
    ],
  };
}
