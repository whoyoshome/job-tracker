import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app';

describe('createApp', () => {
  it('answers HTTP requests without listening on a fixed port', async () => {
    // No routes yet: Express's default handler (finalhandler) answers 404.
    const response = await request(createApp()).get('/');

    assert.equal(response.status, 404);
  });

  it('does not send X-Powered-By', async () => {
    const response = await request(createApp()).get('/');

    assert.equal(response.headers['x-powered-by'], undefined);
  });
});
