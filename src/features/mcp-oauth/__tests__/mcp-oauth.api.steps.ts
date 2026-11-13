import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { oauthApiSteps } from './mcp-oauth.api.support';

autoBindSteps([loadFeature(featurePath(__dirname, 'mcp-oauth.api.feature'))], [oauthApiSteps()]);
