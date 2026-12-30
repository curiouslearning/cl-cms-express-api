Feature: Every test talks to its own app (Git Issue #192)

  supertest starts a bare app on every address and then connects to 127.0.0.1. On macOS another program can already
  hold that port on 127.0.0.1, and it answers instead of the app. So the tests' servers listen on 127.0.0.1 only.

  Scenario: A test context serves its app on 127.0.0.1 only, until it is disposed of
    Given a test context that is ready
    Then its server should listen on "127.0.0.1"
    And GET "/health/live" on it should answer 200
    When the context is disposed of
    Then its server should not listen

  Scenario: A context disposed of before it was ready leaves no server behind
    Given a test context that is disposed of straight away
    Then its server should not listen

  Scenario: A port another program holds on 127.0.0.1 is refused, not shared
    Given another program listening on 127.0.0.1
    Then starting a test server on that program's port should fail with "EADDRINUSE"

  Scenario: An app without a context is served on 127.0.0.1 for one exchange
    Given an app of a test's own that answers with the address it was reached on
    Then GET "/" through a server of its own should answer "127.0.0.1"
    And that server should be closed afterwards, also when the exchange fails

  Scenario: A pool that fails to close does not leave the local object store behind (Git Issue #199)
    Given a local object store directory and a pool that fails to close
    Then releasing them should fail with "pool did not close"
    And the directory should be gone

  Scenario: A server that does not listen yet is refused, so supertest never starts one
    Then a request to a server that is not listening should be refused with "not listening on 127.0.0.1"

  Scenario: A refusal sent before a large body is read still reaches the test
    Given an app of a test's own that refuses every request with 401 without reading its body
    Then a 9 MB body posted to it 5 times should be answered 401 each time
    And each request should have asked to keep its connection open

  Scenario: No test starts a server on every address
    Then no test file should reach supertest or listen except through 127.0.0.1

  Scenario Outline: The check recognises every way around the shared server
    Then the test source "<source>" should be reported as <verdict>

    Examples:
      | source                                                    | verdict     |
      | import request from 'supertest';                          | a violation |
      | import request, { type Response } from "supertest";       | a violation |
      | import { agent } from 'supertest';                        | a violation |
      | import 'supertest';                                       | a violation |
      | import Test from 'supertest/lib/test';                    | a violation |
      | import superagent from 'superagent';                      | a violation |
      | export { default as request } from 'supertest';           | a violation |
      | export * from 'supertest';                                | a violation |
      | const { default: request } = await import('supertest');   | a violation |
      | const request = require('supertest');                     | a violation |
      | const request = require(`supertest`);                     | a violation |
      | const request = jest.requireActual('supertest');          | a violation |
      | const r = jest.requireActual<typeof import('supertest')>('supertest'); | a violation |
      | const r = jest.requireActual<Supertest>('supertest');     | a violation |
      | import type { Response, Test } from 'supertest';          | fine        |
      | export type { Test } from 'supertest';                    | fine        |
      | app.listen(0);                                            | a violation |
      | server.listen(0, '0.0.0.0', done);                        | a violation |
      | server.listen(Number(port), () => { say('127.0.0.1'); }); | a violation |
      | server.listen(0, '127.0.0.1', done);                      | fine        |
      | server.listen(0, "127.0.0.1");                            | fine        |
      | server.listen(Number(port), '127.0.0.1');                 | fine        |
      | server.listen({ port: 0, host: '127.0.0.1' });            | fine        |
