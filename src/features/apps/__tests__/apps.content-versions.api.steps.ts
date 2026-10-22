import { bindApiFeature } from '@test/support/api-steps';

// Each scenario saves an FTM schema version and writes full FTM documents: allow for a loaded machine.
jest.setTimeout(30_000);

bindApiFeature(__dirname, 'apps.content-versions.api.feature');
