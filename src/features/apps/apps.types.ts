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

/** One app with its schema. */
export interface App extends AppSummary {
  schema: Record<string, unknown>;
  createdBy: string;
  /** Where the app serves its schema: derived from `url` (contract v2 §4). */
  schemaUrl: string;
  /** The last successful fetch of the schema from the app; null when it was uploaded. */
  schemaFetchedAt: string | null;
}
