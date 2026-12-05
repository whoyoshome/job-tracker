import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { describe, it } from 'node:test';
import type { Express } from 'express';
import request from 'supertest';
import { InMemoryApplicationStore } from '../src/applications/in-memory-store';
import {
  parseId,
  parseListQuery,
  validateCreate,
} from '../src/applications/validation';
import { HttpError } from '../src/http-error';
import { createTestApp } from './support';

const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

const validBody = {
  company: 'Acme',
  role: 'Backend Engineer',
  source: 'linkedin',
  appliedAt: '2026-12-03',
};

/** Asserts that `fn` throws an HttpError(400) with exactly these messages. */
function assertBadRequest(fn: () => unknown, messages: string[]): void {
  assert.throws(fn, (error: unknown) => {
    assert.ok(error instanceof HttpError);
    assert.equal(error.status, 400);
    assert.deepEqual(error.bodyMessage, messages);
    return true;
  });
}

const STATUS_MESSAGE =
  'status must be one of: applied, screening, interview, offer, rejected, withdrawn';
const ID_MESSAGE = 'id must be an integer from 1 to 2147483647';

const badRequest = (message: string[]) => ({
  message,
  error: 'Bad Request',
  statusCode: 400,
});
const notFound = (id: number) => ({
  message: `Application ${id} not found`,
  error: 'Not Found',
  statusCode: 404,
});
const UNSUPPORTED_MEDIA_TYPE = {
  message: 'Content-Type must be application/json',
  error: 'Unsupported Media Type',
  statusCode: 415,
};

/**
 * Sends `POST /applications` as raw HTTP/1.1 text, so the test decides
 * exactly which headers describe the body. Supertest cannot send a POST
 * without a Content-Length: it adds `Content-Length: 0` when there is no body.
 */
async function rawPost(
  app: Express,
  headers: string[],
  body = '',
): Promise<{ status: number; body: unknown }> {
  const server = createServer(app).listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const { port } = server.address() as AddressInfo;
    const socket = connect(port, '127.0.0.1');
    await once(socket, 'connect');
    const chunks: Buffer[] = [];
    socket.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });
    socket.write(
      [
        'POST /applications HTTP/1.1',
        'Host: localhost',
        'Connection: close',
        ...headers,
        '',
        body,
      ].join('\r\n'),
    );
    await once(socket, 'end');
    const text = Buffer.concat(chunks).toString('utf8');
    return {
      status: Number(text.slice('HTTP/1.1 '.length, 'HTTP/1.1 '.length + 3)),
      body: JSON.parse(text.slice(text.indexOf('\r\n\r\n') + 4)) as unknown,
    };
  } finally {
    server.close();
  }
}

describe('POST /applications', () => {
  it('creates an application with status applied by default', async () => {
    const { app } = createTestApp();

    const response = await request(app)
      .post('/applications')
      .send({ ...validBody, company: '  Acme  ' });

    assert.equal(response.status, 201);
    assert.match(response.headers['content-type'], /^application\/json/);
    const { createdAt, updatedAt, ...rest } = response.body as Record<
      string,
      unknown
    >;
    assert.deepEqual(rest, {
      id: 1,
      company: 'Acme',
      role: 'Backend Engineer',
      source: 'linkedin',
      status: 'applied',
      appliedAt: '2026-12-03',
    });
    assert.match(String(createdAt), ISO_TIMESTAMP);
    assert.equal(updatedAt, createdAt);
  });

  it('keeps an explicit status and returns the row on GET', async () => {
    const { app } = createTestApp();

    const created = await request(app)
      .post('/applications')
      .send({ ...validBody, status: 'interview' });
    const fetched = await request(app).get('/applications/1');

    assert.equal(created.status, 201);
    assert.equal((created.body as { status: string }).status, 'interview');
    assert.equal(fetched.status, 200);
    assert.deepEqual(fetched.body, created.body);
  });

  it('answers 400 for an invalid body and stores nothing', async () => {
    const { app, store } = createTestApp();

    const response = await request(app)
      .post('/applications')
      .send({ ...validBody, source: 'newspaper' });

    assert.equal(response.status, 400);
    assert.deepEqual(
      response.body,
      badRequest(['source must be one of: linkedin, getonboard, other']),
    );
    assert.deepEqual(await store.list(), []);
  });

  it('answers 400 for an unknown field', async () => {
    const { app } = createTestApp();

    const response = await request(app)
      .post('/applications')
      .send({ ...validBody, salary: 1 });

    assert.equal(response.status, 400);
    assert.deepEqual(
      response.body,
      badRequest(['property salary should not exist']),
    );
  });

  it('answers 400 for a JSON body that is not an object', async () => {
    const { app } = createTestApp();

    const response = await request(app).post('/applications').send([validBody]);

    assert.equal(response.status, 400);
    assert.deepEqual(
      response.body,
      badRequest(['request body must be a JSON object']),
    );
  });

  it('answers 415 for a text/plain body', async () => {
    const { app } = createTestApp();

    const response = await request(app)
      .post('/applications')
      .set('Content-Type', 'text/plain')
      .send(JSON.stringify(validBody));

    assert.equal(response.status, 415);
    assert.deepEqual(response.body, UNSUPPORTED_MEDIA_TYPE);
  });

  it('answers 415 for a form body', async () => {
    const { app } = createTestApp();

    const response = await request(app)
      .post('/applications')
      .type('form')
      .send(validBody);

    assert.equal(response.status, 415);
    assert.deepEqual(response.body, UNSUPPORTED_MEDIA_TYPE);
  });

  it('answers 415 for an empty body without a Content-Type', async () => {
    const { app } = createTestApp();

    // Supertest sends `Content-Length: 0` and no Content-Type.
    const response = await request(app).post('/applications');

    assert.equal(response.status, 415);
    assert.deepEqual(response.body, UNSUPPORTED_MEDIA_TYPE);
  });

  // A request declares a body with Content-Length (even 0) or
  // Transfer-Encoding. req.is() and express.json() ignore Content-Type when
  // no body is declared.
  for (const headers of [[], ['Content-Type: application/json']]) {
    it(`answers 415 when no body is declared (headers: ${headers.join(', ') || 'none'})`, async () => {
      const { app } = createTestApp();

      const response = await rawPost(app, headers);

      assert.equal(response.status, 415);
      assert.deepEqual(response.body, UNSUPPORTED_MEDIA_TYPE);
    });
  }

  it('validates an empty JSON body (Content-Length: 0) as {}', async () => {
    const { app, store } = createTestApp();

    const response = await rawPost(app, [
      'Content-Length: 0',
      'Content-Type: application/json',
    ]);

    assert.equal(response.status, 400);
    assert.deepEqual(
      response.body,
      badRequest([
        'company must be a non-empty string',
        'role must be a non-empty string',
        'source must be one of: linkedin, getonboard, other',
        'appliedAt must be a real calendar date in YYYY-MM-DD format',
      ]),
    );
    assert.deepEqual(await store.list(), []);
  });
});

describe('automatic HEAD and OPTIONS (Express router)', () => {
  for (const [path, allowed] of [
    ['/applications', 'GET, HEAD, POST'],
    ['/applications/1', 'DELETE, GET, HEAD'],
  ] as const) {
    it(`answers OPTIONS ${path} with the methods its routes define`, async () => {
      const { app } = createTestApp();

      const response = await request(app).options(path);

      assert.equal(response.status, 200);
      assert.equal(response.headers['allow'], allowed);
      assert.equal(response.text, allowed);
    });
  }

  it('answers OPTIONS for a path without routes with the 404', async () => {
    const { app } = createTestApp();

    const response = await request(app).options('/nope');

    assert.equal(response.status, 404);
  });

  it('answers HEAD with the GET route, without a body', async () => {
    const { app } = createTestApp();

    const response = await request(app).head('/applications');

    assert.equal(response.status, 200);
    assert.match(response.headers['content-type'], /^application\/json/);
    assert.equal(response.text, undefined);
  });
});

describe('GET /applications', () => {
  it('returns an empty list', async () => {
    const { app } = createTestApp();

    const response = await request(app).get('/applications');

    assert.equal(response.status, 200);
    assert.deepEqual(response.body, { items: [] });
  });

  it('orders by appliedAt descending, then id descending', async () => {
    const { app } = createTestApp();
    for (const appliedAt of ['2026-11-01', '2026-12-01', '2026-11-01']) {
      await request(app)
        .post('/applications')
        .send({ ...validBody, appliedAt });
    }

    const response = await request(app).get('/applications');

    const items = (response.body as { items: { id: number }[] }).items;
    assert.deepEqual(
      items.map((item) => item.id),
      [2, 3, 1],
    );
  });

  it('filters by status', async () => {
    const { app } = createTestApp();
    await request(app).post('/applications').send(validBody);
    await request(app)
      .post('/applications')
      .send({ ...validBody, status: 'offer' });

    const response = await request(app).get('/applications?status=offer');

    const items = (response.body as { items: { id: number }[] }).items;
    assert.deepEqual(
      items.map((item) => item.id),
      [2],
    );
  });

  for (const [query, message] of [
    ['status=bogus', STATUS_MESSAGE],
    ['status=', STATUS_MESSAGE],
    ['status=offer&status=applied', STATUS_MESSAGE],
    ['page=2', 'property page should not exist'],
  ] as const) {
    it(`answers 400 for ?${query}`, async () => {
      const { app } = createTestApp();

      const response = await request(app).get(`/applications?${query}`);

      assert.equal(response.status, 400);
      assert.deepEqual(response.body, badRequest([message]));
    });
  }
});

describe('GET /applications/:id and DELETE /applications/:id', () => {
  for (const id of ['abc', '0', '007', '-1', '1.5', '1e3', '2147483648']) {
    it(`answers 400 for the id ${id}`, async () => {
      const { app } = createTestApp();

      const get = await request(app).get(`/applications/${id}`);
      const del = await request(app).delete(`/applications/${id}`);

      assert.equal(get.status, 400);
      assert.deepEqual(get.body, badRequest([ID_MESSAGE]));
      assert.equal(del.status, 400);
      assert.deepEqual(del.body, badRequest([ID_MESSAGE]));
    });
  }

  it('answers 404 for an id that does not exist', async () => {
    const { app } = createTestApp();

    const get = await request(app).get('/applications/42');
    const del = await request(app).delete('/applications/42');

    assert.equal(get.status, 404);
    assert.deepEqual(get.body, notFound(42));
    assert.equal(del.status, 404);
    assert.deepEqual(del.body, notFound(42));
  });

  it('deletes with 204, after which the id is 404', async () => {
    const { app } = createTestApp();
    await request(app).post('/applications').send(validBody);

    const deleted = await request(app).delete('/applications/1');
    const fetched = await request(app).get('/applications/1');

    assert.equal(deleted.status, 204);
    assert.equal(deleted.text, '');
    assert.equal(fetched.status, 404);
    assert.deepEqual(fetched.body, notFound(1));
  });
});

describe('validateCreate', () => {
  it('trims text and defaults status to applied', () => {
    assert.deepEqual(
      validateCreate({ ...validBody, role: ' Backend Engineer ' }),
      { ...validBody, status: 'applied' },
    );
  });

  it('lists one message per invalid or missing field', () => {
    assertBadRequest(
      () => validateCreate({ company: '   ', status: null, extra: true }),
      [
        'property extra should not exist',
        'company must be a non-empty string',
        'role must be a non-empty string',
        'source must be one of: linkedin, getonboard, other',
        STATUS_MESSAGE,
        'appliedAt must be a real calendar date in YYYY-MM-DD format',
      ],
    );
  });

  for (const body of [undefined, null, 'text', 42, [validBody]]) {
    it(`rejects the body ${JSON.stringify(body)}`, () => {
      assertBadRequest(
        () => validateCreate(body),
        ['request body must be a JSON object'],
      );
    });
  }

  for (const appliedAt of ['2024-02-29', '2026-12-31', '0001-01-01']) {
    it(`accepts the date ${appliedAt}`, () => {
      assert.equal(
        validateCreate({ ...validBody, appliedAt }).appliedAt,
        appliedAt,
      );
    });
  }

  for (const appliedAt of [
    '2026-02-29',
    '2026-04-31',
    '2026-13-01',
    '2026-00-10',
    '2026-01-00',
    '2026-1-01',
    '2026-12-03T00:00:00Z',
    20261203,
  ]) {
    it(`rejects the date ${JSON.stringify(appliedAt)}`, () => {
      assertBadRequest(
        () => validateCreate({ ...validBody, appliedAt }),
        ['appliedAt must be a real calendar date in YYYY-MM-DD format'],
      );
    });
  }
});

describe('parseId', () => {
  it('accepts canonical integers from 1 to 2147483647', () => {
    assert.equal(parseId('1'), 1);
    assert.equal(parseId('2147483647'), 2147483647);
  });

  it('rejects anything else', () => {
    for (const raw of [
      '',
      '0',
      '007',
      '-1',
      '+1',
      '1.5',
      '1e3',
      ' 1',
      '2147483648',
    ]) {
      assertBadRequest(() => parseId(raw), [ID_MESSAGE]);
    }
  });
});

describe('parseListQuery', () => {
  it('returns undefined without a status and the status otherwise', () => {
    assert.equal(parseListQuery({}), undefined);
    assert.equal(parseListQuery({ status: 'offer' }), 'offer');
  });

  it('rejects unknown parameters and invalid or repeated status', () => {
    assertBadRequest(
      () => parseListQuery({ status: ['offer', 'applied'], page: '2' }),
      ['property page should not exist', STATUS_MESSAGE],
    );
  });
});

describe('InMemoryApplicationStore', () => {
  it('returns copies, so callers cannot change stored rows', async () => {
    const store = new InMemoryApplicationStore();
    const created = await store.create({
      ...validBody,
      source: 'other',
      status: 'applied',
    });

    created.company = 'Changed';
    const listed = await store.list();
    const first = listed[0];
    assert.ok(first);
    first.company = 'Changed again';

    assert.equal((await store.findById(created.id))?.company, 'Acme');
  });

  it('reports whether a delete removed a row', async () => {
    const store = new InMemoryApplicationStore();
    const created = await store.create({
      ...validBody,
      source: 'other',
      status: 'applied',
    });

    assert.equal(await store.delete(created.id), true);
    assert.equal(await store.delete(created.id), false);
  });
});
