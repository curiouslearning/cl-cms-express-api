import { bindApiFeature } from '@test/support/api-steps';

// Each scenario writes a full FTM document: allow for a loaded machine.
jest.setTimeout(30_000);

bindApiFeature(__dirname, 'apps.drafts.api.feature');
