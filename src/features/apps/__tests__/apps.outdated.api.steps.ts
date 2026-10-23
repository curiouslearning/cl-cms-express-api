import { bindApiFeature } from '@test/support/api-steps';

// Each scenario writes several schema versions, phonics changes and content versions: allow for a loaded machine.
jest.setTimeout(30_000);

bindApiFeature(__dirname, 'apps.outdated.api.feature');
