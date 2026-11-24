import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { totalFiles, type FileBytes } from '../file-bytes';

/** `a:300` = a file with its size, `a:?` = a file without a known size, `-` = a slot with no file. */
const fileOf = (spec: string): { key: string | null; bytes: number | null } => {
  if (spec === '-') return { key: null, bytes: null };
  const [key = '', size = ''] = spec.split(':');
  return { key, bytes: size === '?' ? null : Number(size) };
};

const steps: StepDefinitions = ({ when, then }) => {
  let total: FileBytes;

  when(/^the files "(.*)" are totalled$/, (files: string) => {
    total = totalFiles(files.trim() === '' ? [] : files.split(',').map((part) => fileOf(part.trim())));
  });

  then(/^the total should be (\d+) bytes with (\d+) unknown$/, (bytes: string, unknown: string) => {
    expect(total).toEqual({ bytes: Number(bytes), unknown: Number(unknown) });
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'file-bytes.service.feature'))], [steps]);
