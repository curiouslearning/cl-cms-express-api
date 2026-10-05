import { readFileSync } from 'node:fs';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';

const root = path.resolve(__dirname, '../../../..');

const steps: StepDefinitions = ({ given, then }) => {
  let text = '';
  /** Lines from the last `FROM` on: the runtime stage. */
  const runtime = (): string => text.slice(text.lastIndexOf('\nFROM '));

  given("the repository's Dockerfile", () => {
    text = readFileSync(path.join(root, 'Dockerfile'), 'utf8');
  });

  given("the repository's .dockerignore", () => {
    text = readFileSync(path.join(root, '.dockerignore'), 'utf8');
  });

  then(/^it should have a build stage and a runtime stage based on "(.*)"$/, (image: string) => {
    const stages = text.split('\n').filter((line) => line.startsWith('FROM '));
    expect(stages).toHaveLength(2);
    for (const stage of stages) expect(stage).toContain(image);
  });

  then('the runtime stage should install production dependencies only', () => {
    expect(runtime()).toMatch(/npm ci --omit=dev/);
  });

  then(/^the runtime stage should copy "(.*)" from the build stage and nothing else from the repository$/, (dir: string) => {
    expect(runtime()).toMatch(new RegExp(`COPY --from=build /app/${dir} `));
    const fromRepository = runtime()
      .split('\n')
      .filter((line) => line.startsWith('COPY ') && !line.startsWith('COPY --from=build '))
      .map((line) => line.trim());
    // Only the manifests needed for `npm ci --omit=dev`; no migrations or other source folders.
    expect(fromRepository).toEqual(['COPY package.json package-lock.json ./']);
  });

  then(/^the runtime stage should run as the user "(.*)"$/, (user: string) => {
    expect(runtime()).toMatch(new RegExp(`^USER ${user}$`, 'm'));
  });

  then(/^the runtime stage should set "(.*)"$/, (assignment: string) => {
    expect(runtime()).toContain(assignment);
  });

  then(/^it should expose port (\d+)$/, (port: string) => {
    expect(text).toMatch(new RegExp(`^EXPOSE ${port}$`, 'm'));
  });

  then(/^it should check health at "(.*)"$/, (url: string) => {
    expect(text).toMatch(/^HEALTHCHECK /m);
    expect(text).toContain(url);
  });

  then(/^it should start with "(.*)"$/, (command: string) => {
    const exec = command
      .split(' ')
      .map((part) => JSON.stringify(part))
      .join(', ');
    expect(text).toContain(`CMD [${exec}]`);
  });

  then(/^it should exclude "(.*)", "(.*)", "(.*)", "(.*)", "(.*)" and "(.*)"$/, (...entries: string[]) => {
    const lines = text.split('\n').map((line) => line.trim());
    for (const entry of entries) expect(lines).toContain(entry);
  });

  then(/^it should keep "(.*)"$/, (file: string) => {
    expect(text.split('\n').map((line) => line.trim())).toContain(`!${file}`);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'container.service.feature'))], [steps]);
