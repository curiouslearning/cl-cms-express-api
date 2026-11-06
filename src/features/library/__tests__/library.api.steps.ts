import { bindApiFeature } from '@test/support/api-steps';

// The second scenario saves a schema version and a content: allow for a loaded machine.
jest.setTimeout(30_000);

bindApiFeature(__dirname, 'library.api.feature');
