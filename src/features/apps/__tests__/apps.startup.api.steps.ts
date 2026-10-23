import { bindApiFeature } from '@test/support/api-steps';

// Each scenario restarts the CMS on full FTM documents: allow for a loaded machine.
jest.setTimeout(30_000);

bindApiFeature(__dirname, 'apps.startup.api.feature');
