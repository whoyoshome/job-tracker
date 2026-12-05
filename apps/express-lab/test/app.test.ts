import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import express from 'express';
import request from 'supertest';
import { createApp } from '../src/app';
import { requestId } from '../src/middleware/request-id';
import { requestLogger } from '../src/middleware/request-logger';
import { recordingLog } from './support';

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('createApp', () => {
  it('answers HTTP requests without listening on a fixed port', async () => {
    // No routes yet: Express's default handler (finalhandler) answers 404.
    const response = await request(createApp(recordingLog())).get('/');

    assert.equal(response.status, 404);
  });

  it('does not send X-Powered-By', async () => {
    const response = await request(createApp(recordingLog())).get('/');

    assert.equal(response.headers['x-powered-by'], undefined);
  });
});

describe('requestId middleware', () => {
  it('sends a UUID in X-Request-Id', async () => {
    const response = await request(createApp(recordingLog())).get('/');

    assert.match(response.headers['x-request-id'], UUID);
  });

  it('gives each request a different id', async () => {
    const app = createApp(recordingLog());

    const first = await request(app).get('/');
    const second = await request(app).get('/');

    assert.notEqual(
      first.headers['x-request-id'],
      second.headers['x-request-id'],
    );
  });

  it('ignores a client-supplied X-Request-Id', async () => {
    const response = await request(createApp(recordingLog()))
      .get('/')
      .set('X-Request-Id', 'client-id');

    assert.match(response.headers['x-request-id'], UUID);
  });
});

describe('requestLogger middleware', () => {
  it('logs one line with method, URL, final status, duration and id', async () => {
    const { lines, log } = recordingLog();

    const response = await request(createApp({ log })).get('/nope?page=2');

    assert.equal(lines.length, 1);
    assert.match(
      lines[0] ?? '',
      /^GET \/nope\?page=2 404 \d+\.\dms id=[0-9a-f-]{36}$/,
    );
    assert.ok(lines[0]?.endsWith(`id=${response.headers['x-request-id']}`));
  });

  it('logs every request', async () => {
    const { lines, log } = recordingLog();
    const app = createApp({ log });

    await request(app).get('/a');
    await request(app).post('/b');

    assert.equal(lines.length, 2);
    assert.match(lines[0] ?? '', /^GET \/a 404 /);
    assert.match(lines[1] ?? '', /^POST \/b 404 /);
  });
});

describe('middleware order', () => {
  it('runs middleware in registration order and logs after the handler responds', async () => {
    const events: string[] = [];
    const app = express();
    app.use((_req, res, next) => {
      events.push(`before requestId: ${String(res.locals.requestId)}`);
      next();
    });
    app.use(requestId);
    app.use(
      requestLogger((line) => {
        events.push(`log: ${line}`);
      }),
    );
    app.get('/', (_req, res) => {
      events.push(`handler: ${String(res.locals.requestId)}`);
      res.sendStatus(204);
    });

    const response = await request(app).get('/');
    const id = response.headers['x-request-id'];

    assert.equal(events.length, 3);
    assert.equal(events[0], 'before requestId: undefined');
    assert.equal(events[1], `handler: ${id}`);
    assert.match(events[2] ?? '', /^log: GET \/ 204 \d+\.\dms id=/);
    assert.ok(events[2]?.endsWith(`id=${id}`));
  });
});
