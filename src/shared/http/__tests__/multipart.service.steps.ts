import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import express from 'express';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { Response } from 'supertest';
import { featurePath } from '@test/support/test-app';
import { withTestServer } from '@test/support/test-server';
import { errorHandler, type ErrorBody } from '../error-handler';
import { parseMultipart, type MultipartLimits, type ParsedMultipart } from '../multipart';

interface Seen {
  fields: Record<string, string>;
  file: { size: number; originalName: string; onDisk: boolean; diskSize: number } | undefined;
}

const steps: StepDefinitions = ({ when, then }) => {
  let scratch: string;
  let response: Response;
  let seen: Seen | undefined;

  beforeEach(() => {
    scratch = mkdtempSync(path.join(tmpdir(), 'cl-multipart-'));
    seen = undefined;
  });

  afterEach(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  const appWith = (limits: MultipartLimits): express.Express => {
    const app = express();
    app.post('/upload', async (req, res) => {
      const parsed: ParsedMultipart = await parseMultipart(req, { ...limits, tempRoot: scratch });
      try {
        const file = parsed.files['file'];
        seen = {
          fields: parsed.fields,
          file: file && {
            size: file.size,
            originalName: file.originalName,
            onDisk: existsSync(file.path),
            diskSize: existsSync(file.path) ? statSync(file.path).size : -1,
          },
        };
        res.json({ ok: true });
      } finally {
        await parsed.cleanup();
      }
    });
    app.use(errorHandler);
    return app;
  };

  const defaultLimits: MultipartLimits = { files: { file: 1024 } };

  when(
    /^I upload the field "(.*)" = "(.*)" and a (\d+)-byte file "(.*)" named "(.*)"$/,
    async (name: string, value: string, size: string, field: string, filename: string) => {
      response = await withTestServer(appWith(defaultLimits), (agent) =>
        agent
          .post('/upload')
          .field(name, value)
          .attach(field, Buffer.alloc(Number(size), 1), filename),
      );
    },
  );

  when(/^I upload a (\d+)-byte file "(.*)" with a limit of (\d+) bytes$/, async (size: string, field: string, limit: string) => {
    response = await withTestServer(appWith({ files: { [field]: Number(limit) } }), (agent) =>
      agent
        .post('/upload')
        .attach(field, Buffer.alloc(Number(size), 1), 'big.zip'),
    );
  });

  // Git Issue #149: U+0000 in a text field, and in a file name sent the RFC 5987 way, which busboy decodes.
  when(
    /^I upload the field "(.*)" holding a NUL and a (\d+)-byte file "(.*)" named "(.*)"$/,
    async (name: string, size: string, field: string, filename: string) => {
      response = await withTestServer(appWith(defaultLimits), (agent) =>
        agent
          .post('/upload')
          .field(name, 'a\u0000b')
          .attach(field, Buffer.alloc(Number(size), 1), filename),
      );
    },
  );

  when(/^I upload a (\d+)-byte file "(.*)" whose file name holds a NUL$/, async (size: string, field: string) => {
    const boundary = 'nul149';
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${field}"; filename*=UTF-8''pack%00.zip\r\nContent-Type: application/zip\r\n\r\n`),
      Buffer.alloc(Number(size), 1),
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    response = await withTestServer(appWith(defaultLimits), (agent) => agent.post('/upload').set('Content-Type', `multipart/form-data; boundary=${boundary}`).send(body));
  });

  then(/^the error should be the body's NUL refusal naming "(.*)" with "(.*)"$/, (name: string, message: string) => {
    expect(response.body).toEqual({
      error: { code: 'VALIDATION_ERROR', message: 'The request body cannot contain the NUL character (U+0000)', details: [{ path: [name], message }] },
    });
  });

  when(/^I upload a (\d+)-byte file "(.*)" named "(.*)"$/, async (size: string, field: string, filename: string) => {
    response = await withTestServer(appWith(defaultLimits), (agent) => agent.post('/upload').attach(field, Buffer.alloc(Number(size), 1), filename));
  });

  when('I send a JSON body to the upload handler', async () => {
    response = await withTestServer(appWith(defaultLimits), (agent) => agent.post('/upload').send({ kind: 'lang' }));
  });

  then(/^the response status should be (\d+)$/, (status: string) => {
    expect(response.status).toBe(Number(status));
  });

  then(/^the error code should be "(.*)"$/, (code: string) => {
    expect((response.body as ErrorBody).error.code).toBe(code);
  });

  then(/^the parsed field "(.*)" should be "(.*)"$/, (name: string, value: string) => {
    expect(seen?.fields[name]).toBe(value);
  });

  then(/^the parsed file "(.*)" should be (\d+) bytes named "(.*)" on disk while the handler runs$/, (_field: string, size: string, filename: string) => {
    expect(seen?.file).toEqual({ size: Number(size), originalName: filename, onDisk: true, diskSize: Number(size) });
  });

  then('no temporary upload files should remain', () => {
    expect(readdirSync(scratch)).toEqual([]);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'multipart.service.feature'))], [steps]);
