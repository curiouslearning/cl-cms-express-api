// Public API types of the apps feature (what the routes send back). Dates are ISO 8601 strings.

/** An app in a list. */
export interface AppSummary {
  id: string;
  name: string;
  url: string;
  schemaVersion: string;
  contentCount: number;
  createdAt: string;
  updatedAt: string;
}

/** A content in a list (no document). */
export interface AppContentSummary {
  id: string;
  appId: string;
  name: string;
  langCode: string;
  /** The app's schemaVersion when the document was last validated. */
  schemaVersion: string;
  createdAt: string;
  updatedAt: string;
  /** Absolute URL of the document on the public, credential-free endpoint (what the launched app fetches). */
  publicUrl: string;
}

/** One content with its document. */
export interface AppContent extends AppContentSummary {
  data: Record<string, unknown>;
  createdBy: string;
  updatedBy: string;
}

/** One app with its schema. */
export interface App extends AppSummary {
  schema: Record<string, unknown>;
  createdBy: string;
  /** Where the app serves its schema: derived from `url` (contract v2 §4). */
  schemaUrl: string;
  /** The last successful fetch of the schema from the app; null when it was uploaded. */
  schemaFetchedAt: string | null;
}
