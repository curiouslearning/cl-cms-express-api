import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createLogger, LOG_LEVELS, redact, redactPath, type Logger, type LogLevel } from '../logging';

const asLevel = (value: string): LogLevel => {
  const level = LOG_LEVELS.find((l) => l === value);
  if (!level) throw new Error(`Unknown level ${value}`);
  return level;
};

const steps: StepDefinitions = ({ given, when, then }) => {
  let lines: string[];
  let logger: Logger;

  beforeEach(() => {
    lines = [];
  });

  then(/^redacting "(.*)" should give "(.*)"$/, (input: string, output: string) => {
    expect(redact(input)).toBe(output);
  });

  then(/^redacting a record with the nested value "(.*)" should hide it$/, (secret: string) => {
    expect(JSON.stringify(redact({ outer: { list: [secret] } }))).not.toContain(secret);
  });

  then(/^redacting the request path "(.*)" should give "(.*)"$/, (raw: string, output: string) => {
    expect(redactPath(raw)).toBe(output);
  });

  given(/^a logger at level "(.*)"$/, (level: string) => {
    logger = createLogger({ level: asLevel(level), write: (line) => lines.push(line) });
  });

  when(/^it logs "(.*)" at "(.*)", "(.*)" at "(.*)" and "(.*)" at "(.*)"$/, (...args: string[]) => {
    for (let i = 0; i < args.length; i += 2) {
      const level = asLevel(args[i + 1] ?? '');
      if (level !== 'silent') logger[level](args[i] ?? '');
    }
  });

  then(/^it should have written "(.*)"$/, (list: string) => {
    expect(lines.map((line) => (JSON.parse(line) as { msg: string }).msg).join(', ')).toBe(list);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'logging.service.feature'))], [steps]);
