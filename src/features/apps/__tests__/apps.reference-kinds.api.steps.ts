import { bindApiFeature } from '@test/support/api-steps';

// Each scenario saves an app, library items and content versions: allow for a loaded machine.
jest.setTimeout(30_000);

bindApiFeature(__dirname, 'apps.reference-kinds.api.feature');
