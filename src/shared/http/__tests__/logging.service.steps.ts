import { DrizzleQueryError } from 'drizzle-orm';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { DatabaseError } from 'pg';
import { decodeEverything, encodedPath } from '@test/support/encoding';
import { featurePath } from '@test/support/test-app';
import { createLogger, errorFields, LOG_LEVELS, redact, redactPath, UNDECODABLE_PATH, type Logger, type LogLevel } from '../logging';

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

  then(/^redacting a record whose field "(.*)" holds "(.*)" should show "(.*)"$/, (field: string, value: string, shown: string) => {
    expect(redact({ nested: { [field]: value } })).toEqual({ nested: { [field]: shown } });
  });

  then(/^redacting a record whose field "(.*)" holds the list (\[.*\]) should show (\[.*\])$/, (field: string, value: string, shown: string) => {
    expect(redact({ nested: { [field]: JSON.parse(value) as unknown } })).toEqual({ nested: { [field]: JSON.parse(shown) as unknown } });
  });

  then(/^redacting the request path "(.*)" should give "(.*)"$/, (raw: string, output: string) => {
    expect(redactPath(raw)).toBe(output);
  });

  const expectHidden = (logged: string, secret: string): void => {
    const readable = [logged, decodeEverything(logged)];
    const pieces = Array.from({ length: secret.length - 7 }, (_, start) => secret.slice(start, start + 8));
    expect(pieces.filter((piece) => readable.some((text) => text.includes(piece)))).toEqual([]);
  };

  then(/^redacting the request path "(.*)" should hide "(.*)"$/, (raw: string, secret: string) => {
    expectHidden(redactPath(raw), secret);
  });

  then(/^redacting the request path "(.*)" with "(.*)" encoded (\d+) levels? deep should hide it$/, (template: string, inner: string, levels: string) => {
    const secret = inner.split('/').pop() ?? inner;
    expectHidden(redactPath(encodedPath(template, inner, Number(levels))), secret);
  });

  then(/^redacting the request path "(.*)" with "(.*)" encoded (\d+) levels? deep should be replaced whole$/, (template: string, inner: string, levels: string) => {
    expect(redactPath(encodedPath(template, inner, Number(levels)))).toBe(UNDECODABLE_PATH);
  });

  then(/^a logger writing the request id "(.*)" and the note "(.*)" should keep the id and hide the note$/, (id: string, note: string) => {
    const written: string[] = [];
    createLogger({ write: (line) => written.push(line) })
      .child({ reqId: id })
      .info('x', { note });
    const line = JSON.parse(written[0] ?? '{}') as { reqId?: string; note?: string };
    expect(line.reqId).toBe(id);
    expect(line.note).toBe('[redacted]');
  });

  let thrown: Error | undefined;
  let logged: { err: { stack?: string } } | undefined;
  given(/^a database error whose message quotes the statement for "(.*)"$/, (email: string) => {
    thrown = new Error(`Failed query: select * from users where email = $1\nparams: ${email}`);
    thrown.name = 'DatabaseError';
    (thrown as Error & { severity?: string }).severity = 'ERROR';
  });
  given(/^an error whose message is "(.*)"$/, (message: string) => {
    thrown = new Error(message);
  });
  // The real classes (Git Issue #149): drizzle's wrapper never sets its own name, and the driver's error is named after
  // the protocol message ("error"); its fields are set after construction, as the protocol parser sets them.
  given(
    /^the query builder's error around a driver error, for a query with the parameter "(.*)", where:$/,
    (parameter: string, rows: { field: string; value: string }[]) => {
      const driver = new DatabaseError('duplicate key value violates unique constraint "users_email_unique"', 120, 'error');
      for (const { field, value } of rows) Object.assign(driver, { [field]: value });
      thrown = new DrizzleQueryError('insert into "users" ("email") values ($1)', [parameter], driver);
    },
  );
  then(/^the logged error without its stack should be (\{.*\})$/, (json: string) => {
    expect({ ...logged?.err, stack: undefined }).toEqual(JSON.parse(json));
  });
  let written = '';
  when(/^a logger writes it in the field "(.*)"$/, (field: string) => {
    createLogger({ write: (line) => (written = line) }).error('x', { [field]: thrown });
  });
  then(/^the written line's field "(.*)" should be (\{.*\})$/, (field: string, json: string) => {
    expect((JSON.parse(written) as Record<string, unknown>)[field]).toEqual(JSON.parse(json));
  });
  then(/^the written line should not contain "(.*)"$/, (text: string) => {
    expect(written).not.toContain(text);
  });
  when('its log fields are built with the stack', () => {
    logged = errorFields(thrown, true) as { err: { stack?: string } };
  });
  then(/^the logged error should not contain "(.*)"$/, (text: string) => {
    expect(JSON.stringify(logged)).not.toContain(text);
  });
  then(/^the logged error should contain "(.*)"$/, (text: string) => {
    expect(JSON.stringify(logged)).toContain(text);
  });
  then('the logged error should have a stack', () => {
    expect(logged?.err.stack ?? '').toContain('    at ');
  });
  then('the logged error should have a stack that starts at its first frame', () => {
    expect(logged?.err.stack ?? '').toMatch(/^\s+at /);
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
