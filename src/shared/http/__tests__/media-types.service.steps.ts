import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { captureError } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import { UnsupportedMediaTypeError } from '../errors';
import { checkAudioContent, mediaType } from '../media-types';

const ascii = (text: string): number[] => Array.from(Buffer.from(text, 'latin1'));
const HEADS: Record<string, number[]> = {
  'an ID3 tag': [...ascii('ID3'), 4, 0, 0, 0, 0, 0, 0, 0, 0],
  'an MP3 frame sync': [0xff, 0xfb, 0x90, 0x64, 0, 0, 0, 0, 0, 0, 0, 0],
  'a RIFF WAVE header': [...ascii('RIFF'), 36, 0, 0, 0, ...ascii('WAVE')],
  'a RIFF AVI header': [...ascii('RIFF'), 36, 0, 0, 0, ...ascii('AVI ')],
  'an OggS header': [...ascii('OggS'), 0, 2, 0, 0, 0, 0, 0, 0],
  'an EBML header': [0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0, 0, 0, 0],
  'plain text': ascii('hello world, not audio'),
  'too few bytes': ascii('RIFF'),
};

const steps: StepDefinitions = ({ when, then }) => {
  let error: unknown;
  when(/^I check (.*) against "([^"]*)"$/, async (bytes: string, type: string) => {
    const head = HEADS[bytes];
    const media = mediaType('audio', type);
    if (!head || !media) throw new Error(`Unknown fixture ${bytes} or type ${type}`);
    error = await captureError(() => {
      checkAudioContent(media, new Uint8Array(head));
      return Promise.resolve();
    });
  });
  then('the check should pass', () => {
    expect(error).toBeUndefined();
  });
  then(/^the check should fail with 415 mentioning "([^"]*)"$/, (type: string) => {
    expect(error).toBeInstanceOf(UnsupportedMediaTypeError);
    expect((error as UnsupportedMediaTypeError).message).toContain(type);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'media-types.service.feature'))], [steps]);
