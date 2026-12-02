/** One spec document, loaded at start-up (data-model.md). */
export interface DeveloperSpecDocument {
  id: string;
  title: string;
  /** major.minor, from the document's front matter. */
  version: string;
  /** YYYY-MM-DD, from the document's front matter. */
  updated: string;
  /** The whole file, front matter included. */
  markdown: string;
  /** UTF-8 length of `markdown`. */
  bytes: number;
}

/** What the index and the tool's `documents` list show for a document. */
export interface DeveloperSpecSummary {
  id: string;
  title: string;
  version: string;
  updated: string;
  bytes: number;
  /** Absolute public URL of the document's Markdown. */
  url: string;
}

/** The loaded documents, in catalogue order; the first is the default (the main spec). */
export interface DeveloperSpec {
  documents: readonly DeveloperSpecDocument[];
  /** The document with this id, or undefined. */
  find: (id: string) => DeveloperSpecDocument | undefined;
  /** The main spec. */
  main: DeveloperSpecDocument;
  /** Every document's summary, with URLs under `publicBase`. */
  summaries: (publicBase: string) => DeveloperSpecSummary[];
}
