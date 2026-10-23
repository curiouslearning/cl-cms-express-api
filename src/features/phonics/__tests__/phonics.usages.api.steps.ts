import { bindApiFeature } from '@test/support/api-steps';

// Each scenario saves schema versions and content versions: allow for a loaded machine.
jest.setTimeout(30_000);

bindApiFeature(__dirname, 'phonics.usages.api.feature');
