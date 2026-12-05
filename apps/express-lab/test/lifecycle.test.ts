import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, get, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, it } from 'node:test';
import express, {
  type ErrorRequestHandler,
  type Express,
  type RequestHandler,
} from 'express';
import request from 'supertest';
import { errorHandler } from '../src/middleware/error-handler';
import { notFound } from '../src/middleware/not-found';
import { requestId } from '../src/middleware/request-id';
import { requestLogger } from '../src/middleware/request-logger';
import { requireJson } from '../src/middleware/require-json';

/**
 * These tests build small apps from the lab's real middleware, each wrapped
 * so that it records its name when Express calls it. The recorded events are
 * the order in which Express actually ran the pieces for one request.
 */

/** Records `name` when Express calls the middleware, then runs it. */
function trace(
  events: string[],
  name: string,
  handler: RequestHandler,
): RequestHandler {
  return (req, res, next) => {
    events.push(name);
    return handler(req, res, next);
  };
}

/** Same for an error handler; it must keep four parameters. */
function traceError(
  events: string[],
  name: string,
  handler: ErrorRequestHandler,
): ErrorRequestHandler {
  return (err: unknown, req, res, next) => {
    events.push(name);
    return handler(err, req, res, next);
  };
}

/** The application-level pieces of createApp, in the same order. */
function appWithLabMiddleware(events: string[]): Express {
  const app = express();
  app.use(trace(events, 'requestId', requestId));
  app.use(
    trace(
      events,
      'requestLogger',
      requestLogger((line) => {
        events.push(`finish: ${line}`);
      }),
    ),
  );
  app.use(trace(events, 'express.json', express.json()));
  return app;
}

/** The closing pieces of createApp: notFound, then the error handler. */
function closeWithErrorHandling(app: Express, events: string[]): void {
  app.use(trace(events, 'notFound', notFound));
  app.use(
    traceError(
      events,
      'errorHandler',
      errorHandler(() => {
        events.push('errorHandler logged an unexpected error');
      }),
    ),
  );
}

/**
 * Splits off the last event, the access log line written on 'finish', and
 * checks it: it must be the last thing that happened for the request.
 */
function assertFinishedLast(events: string[], expected: RegExp): string[] {
  const last = events.at(-1) ?? '';
  assert.match(last, expected);
  return events.slice(0, -1);
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve = (): void => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('request lifecycle: the normal path', () => {
  it('runs every piece in registration order, from node:http to finish', async () => {
    const events: string[] = [];
    const app = appWithLabMiddleware(events);
    app.post(
      '/items',
      trace(events, 'requireJson', requireJson),
      trace(events, 'route handler', (req, res) => {
        events.push(`route handler sees body ${JSON.stringify(req.body)}`);
        res.status(201).json({ created: true });
      }),
    );
    closeWithErrorHandling(app, events);

    // An Express app is a plain (req, res) listener of node:http's 'request'
    // event. A listener added first shows where Express's work starts.
    const server = createServer();
    server.on('request', () => {
      events.push("node:http 'request'");
    });
    server.on('request', app);

    const response = await request(server).post('/items').send({ name: 'x' });

    assert.equal(response.status, 201);
    assert.deepEqual(assertFinishedLast(events, /^finish: POST \/items 201 /), [
      "node:http 'request'",
      'requestId',
      'requestLogger',
      'express.json',
      'requireJson',
      'route handler',
      'route handler sees body {"name":"x"}',
    ]);
  });

  it('passes through every application middleware before the 404', async () => {
    const events: string[] = [];
    const app = appWithLabMiddleware(events);
    closeWithErrorHandling(app, events);

    const response = await request(app).get('/nope');

    assert.equal(response.status, 404);
    assert.deepEqual(assertFinishedLast(events, /^finish: GET \/nope 404 /), [
      'requestId',
      'requestLogger',
      'express.json',
      'notFound',
      'errorHandler',
    ]);
  });
});

describe('request lifecycle: the error path', () => {
  const failures: Record<string, RequestHandler> = {
    'throws synchronously': () => {
      throw new Error('thrown');
    },
    'calls next(err)': (_req, _res, next) => {
      next(new Error('passed to next'));
    },
    'returns a rejected promise': async () => {
      throw new Error('rejected');
    },
  };

  for (const [name, failing] of Object.entries(failures)) {
    it(`skips the remaining normal middleware when a middleware ${name}`, async () => {
      const events: string[] = [];
      const app = appWithLabMiddleware(events);
      app.get(
        '/fail',
        trace(events, 'failing route middleware', failing),
        trace(events, 'route handler', (_req, res) => {
          res.send('unreachable');
        }),
      );
      app.use(
        trace(events, 'later application middleware', (_req, _res, next) => {
          next();
        }),
      );
      closeWithErrorHandling(app, events);

      const response = await request(app).get('/fail');

      assert.equal(response.status, 500);
      assert.deepEqual(assertFinishedLast(events, /^finish: GET \/fail 500 /), [
        'requestId',
        'requestLogger',
        'express.json',
        'failing route middleware',
        'errorHandler',
        'errorHandler logged an unexpected error',
      ]);
    });
  }

  it('jumps from a failing body parser straight to the error handler', async () => {
    const events: string[] = [];
    const app = appWithLabMiddleware(events);
    app.post(
      '/items',
      trace(events, 'requireJson', requireJson),
      trace(events, 'route handler', (_req, res) => {
        res.sendStatus(201);
      }),
    );
    closeWithErrorHandling(app, events);

    const response = await request(app)
      .post('/items')
      .set('Content-Type', 'application/json')
      .send('{"name": ');

    assert.equal(response.status, 400);
    assert.deepEqual(assertFinishedLast(events, /^finish: POST \/items 400 /), [
      'requestId',
      'requestLogger',
      'express.json',
      'errorHandler',
    ]);
  });
});

describe("request lifecycle: next('route')", () => {
  function appWithTwoMatchingRoutes(events: string[]): Express {
    const app = express();
    app.get(
      '/items/:id',
      trace(events, 'first route: check', (req, _res, next) => {
        next(req.params.id === 'legacy' ? 'route' : undefined);
      }),
      trace(events, 'first route: handler', (_req, res) => {
        res.send('first route');
      }),
    );
    app.get(
      '/items/:id',
      trace(events, 'second route: handler', (_req, res) => {
        res.send('second route');
      }),
    );
    return app;
  }

  it('without it, the first matching route answers', async () => {
    const events: string[] = [];

    const response = await request(appWithTwoMatchingRoutes(events)).get(
      '/items/1',
    );

    assert.equal(response.text, 'first route');
    assert.deepEqual(events, ['first route: check', 'first route: handler']);
  });

  it('skips the rest of the current route and continues with the next matching route', async () => {
    const events: string[] = [];

    const response = await request(appWithTwoMatchingRoutes(events)).get(
      '/items/legacy',
    );

    assert.equal(response.text, 'second route');
    assert.deepEqual(events, ['first route: check', 'second route: handler']);
  });
});

describe('request lifecycle: a middleware that never continues', () => {
  it('leaves the request open until the client gives up', async () => {
    const events: string[] = [];
    const stuck = deferred();
    const serverSideClosed = deferred();

    const app = express();
    app.use(
      requestLogger((line) => {
        events.push(`finish: ${line}`);
      }),
    );
    app.use((_req, res) => {
      // Neither responds nor calls next(): Express has nothing left to run.
      events.push('stuck middleware');
      res.on('close', () => {
        events.push(
          `server response closed, headersSent=${res.headersSent}, finished=${res.writableFinished}`,
        );
        serverSideClosed.resolve();
      });
      stuck.resolve();
    });
    app.use((_req, res) => {
      events.push('next middleware');
      res.end();
    });

    const server = createServer(app).listen(0, '127.0.0.1');
    try {
      await once(server, 'listening');
      const { port } = server.address() as AddressInfo;

      const client = get({ host: '127.0.0.1', port, path: '/stuck' });
      const outcome = new Promise<string>((resolve) => {
        client.on('response', (response: IncomingMessage) => {
          resolve(`response ${response.statusCode}`);
        });
        client.on('timeout', () => {
          resolve('client timeout');
          client.destroy();
        });
        // destroy() before a response ends the request with "socket hang up".
        client.on('error', () => {});
      });

      // Start the client's idle timeout only once the stuck middleware is
      // known to be running, so the order of events never depends on timing.
      await stuck.promise;
      client.setTimeout(25);

      assert.equal(await outcome, 'client timeout');
      await serverSideClosed.promise;
      // No 'finish' (so no access log line) and nothing after the middleware.
      assert.deepEqual(events, [
        'stuck middleware',
        'server response closed, headersSent=false, finished=false',
      ]);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });
});
