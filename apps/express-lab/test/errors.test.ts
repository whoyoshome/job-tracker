import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import express from 'express';
import request from 'supertest';
import { createApp } from '../src/app';
import type { Application } from '../src/applications/application';
import { InMemoryApplicationStore } from '../src/applications/in-memory-store';
import { errorHandler } from '../src/middleware/error-handler';
import { createTestApp, recordingLog } from './support';

const INTERNAL_ERROR = { statusCode: 500, message: 'Internal server error' };
/** Stands for an internal detail that must never reach a client. */
const SECRET = 'connect ECONNREFUSED D:\\internal\\store.db';

/** A store whose list() rejects with the given reason: a failing dependency. */
class FailingStore extends InMemoryApplicationStore {
  readonly #reason: unknown;

  constructor(reason: unknown) {
    super();
    this.#reason = reason;
  }

  override async list(): Promise<Application[]> {
    throw this.#reason;
  }
}

function appWithFailingStore(reason: unknown) {
  const { lines, log } = recordingLog();
  const app = createApp({ log, store: new FailingStore(reason) });
  return { app, lines };
}

/** The response must carry nothing about the error or the code. */
function assertNoInternals(text: string): void {
  for (const fragment of [SECRET, 'store.db', 'D:\\', '    at ', 'Error:']) {
    assert.ok(!text.includes(fragment), `response contains ${fragment}`);
  }
}

describe('body parser errors', () => {
  it('answers 400 with the parser message for malformed JSON', async () => {
    const { app, store } = createTestApp();

    const response = await request(app)
      .post('/applications')
      .set('Content-Type', 'application/json')
      .send('{"company": ');

    assert.equal(response.status, 400);
    assert.deepEqual(response.body, {
      message: 'Unexpected end of JSON input',
      error: 'Bad Request',
      statusCode: 400,
    });
    assert.deepEqual(await store.list(), []);
  });

  it('answers 413 for a JSON body over 100kb', async () => {
    const { app, store } = createTestApp();

    const response = await request(app)
      .post('/applications')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ company: 'a'.repeat(100 * 1024) }));

    assert.equal(response.status, 413);
    assert.deepEqual(response.body, {
      message: 'request entity too large',
      error: 'Payload Too Large',
      statusCode: 413,
    });
    assert.deepEqual(await store.list(), []);
  });

  it('keeps the status of other parser errors, such as an unsupported charset', async () => {
    const { app } = createTestApp();

    const response = await request(app)
      .post('/applications')
      .set('Content-Type', 'application/json; charset=latin1')
      .send('{}');

    assert.equal(response.status, 415);
    assert.deepEqual(response.body, {
      message: 'unsupported charset "LATIN1"',
      error: 'Unsupported Media Type',
      statusCode: 415,
    });
  });

  it('keeps the status but hides the message of a client error without expose', async () => {
    const { app } = createTestApp();

    // The router fails to decode %E0 and raises a URIError with status 400.
    const response = await request(app).get('/applications/%E0');

    assert.equal(response.status, 400);
    assert.deepEqual(response.body, {
      message: 'Bad Request',
      error: 'Bad Request',
      statusCode: 400,
    });
  });
});

describe('404 for unknown routes', () => {
  for (const [method, path] of [
    ['get', '/nope?page=2'],
    ['post', '/nope'],
    ['get', '/applications/1/extra'],
    ['patch', '/applications/1'],
  ] as const) {
    it(`answers ${method.toUpperCase()} ${path} with Cannot ${method.toUpperCase()}`, async () => {
      const { app } = createTestApp();

      const response = await request(app)[method](path);

      assert.equal(response.status, 404);
      assert.deepEqual(response.body, {
        message: `Cannot ${method.toUpperCase()} ${path}`,
        error: 'Not Found',
        statusCode: 404,
      });
    });
  }

  it('is registered after the routes, so it does not shadow them', async () => {
    const { app } = createTestApp();

    const response = await request(app).get('/applications');

    assert.equal(response.status, 200);
  });
});

describe('unexpected errors', () => {
  for (const env of ['development', 'production']) {
    it(`answers a generic 500 and logs the details once (env ${env})`, async () => {
      const { app, lines } = appWithFailingStore(new Error(SECRET));
      app.set('env', env);

      const response = await request(app).get('/applications');

      assert.equal(response.status, 500);
      assert.match(response.headers['content-type'], /^application\/json/);
      assert.deepEqual(response.body, INTERNAL_ERROR);
      assertNoInternals(response.text);

      const requestId = response.headers['x-request-id'];
      const errorLines = lines.filter((line) => line.startsWith('Unhandled'));
      assert.equal(errorLines.length, 1);
      assert.ok(
        errorLines[0]?.startsWith(
          `Unhandled error on GET /applications id=${requestId}: Error: ${SECRET}`,
        ),
      );
    });
  }

  it('does not serialize a thrown value that is not an Error', async () => {
    const { app, lines } = appWithFailingStore(SECRET);

    const response = await request(app).get('/applications');

    assert.equal(response.status, 500);
    assert.deepEqual(response.body, INTERNAL_ERROR);
    const errorLine = lines.find((line) => line.startsWith('Unhandled')) ?? '';
    assert.match(errorLine, /: a non-Error value was thrown \(string\)$/);
    assert.ok(!errorLine.includes(SECRET));
  });

  it('never exposes a 5xx error, even one marked expose', async () => {
    const error = Object.assign(new Error(SECRET), {
      status: 503,
      expose: true,
    });
    const { app } = appWithFailingStore(error);

    const response = await request(app).get('/applications');

    assert.equal(response.status, 500);
    assert.deepEqual(response.body, INTERNAL_ERROR);
  });

  it('keeps a 4xx status but not the message of an error without expose', async () => {
    const error = Object.assign(new Error(SECRET), { status: 409 });
    const { app, lines } = appWithFailingStore(error);

    const response = await request(app).get('/applications');

    assert.equal(response.status, 409);
    assert.deepEqual(response.body, {
      message: 'Conflict',
      error: 'Conflict',
      statusCode: 409,
    });
    assertNoInternals(response.text);
    assert.equal(
      lines.filter((line) => line.startsWith('Unhandled')).length,
      0,
    );
  });
});

describe('error responses', () => {
  it('keep X-Request-Id, omit X-Powered-By and appear in the access log', async () => {
    const { app, lines } = appWithFailingStore(new Error(SECRET));

    const notFound = await request(app).get('/nope');
    const failed = await request(app).get('/applications');

    for (const response of [notFound, failed]) {
      assert.ok(response.headers['x-request-id']);
      assert.equal(response.headers['x-powered-by'], undefined);
    }
    assert.match(lines[0] ?? '', /^GET \/nope 404 /);
    assert.ok(lines.some((line) => /^GET \/applications 500 /.test(line)));
  });
});

describe('errors after the headers were sent', () => {
  it('are delegated to the default Express handler, which closes the connection', async () => {
    const { lines, log } = recordingLog();
    const delegated: unknown[] = [];
    const failure = new Error('failed while streaming');

    const app = express();
    // Express's default handler prints the stack to stderr unless env is 'test'.
    app.set('env', 'test');
    app.get('/stream', (_req, res) => {
      res.write('partial');
      throw failure;
    });
    const handler = errorHandler(log);
    app.use(
      (
        err: unknown,
        req: express.Request,
        res: express.Response,
        next: express.NextFunction,
      ) => {
        handler(err, req, res, (forwarded?: unknown) => {
          delegated.push(forwarded);
          next(forwarded);
        });
      },
    );

    await assert.rejects(request(app).get('/stream'));

    assert.deepEqual(delegated, [failure]);
    assert.deepEqual(lines, []);
  });
});
