import { bindApiFeature } from '@test/support/api-steps';

// Each scenario saves an app with a schema version and contents: allow for a loaded machine.
jest.setTimeout(30_000);

bindApiFeature(__dirname, 'library.usedby.api.feature');
