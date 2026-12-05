import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HttpError } from '../src/http-error';

describe('HttpError', () => {
  it('builds the API error body for a single message', () => {
    const error = new HttpError(404, 'Application 42 not found');

    assert.deepEqual(error.toBody(), {
      message: 'Application 42 not found',
      error: 'Not Found',
      statusCode: 404,
    });
  });

  it('keeps a list of messages as a list', () => {
    const error = new HttpError(400, ['company is bad', 'role is bad']);

    assert.deepEqual(error.toBody(), {
      message: ['company is bad', 'role is bad'],
      error: 'Bad Request',
      statusCode: 400,
    });
  });

  it('takes the error text from the status', () => {
    assert.equal(
      new HttpError(415, 'x').toBody().error,
      'Unsupported Media Type',
    );
  });

  it('is an Error with a status that Express can read', () => {
    const error = new HttpError(400, ['first', 'second']);

    assert.ok(error instanceof Error);
    assert.equal(error.name, 'HttpError');
    assert.equal(error.status, 400);
    assert.equal(error.message, 'first; second');
  });

  it('copies the list of messages', () => {
    const messages = ['first'];
    const error = new HttpError(400, messages);
    messages.push('second');

    assert.deepEqual(error.toBody().message, ['first']);
  });

  for (const status of [200, 399, 600, 404.5]) {
    it(`rejects status ${status}`, () => {
      assert.throws(() => new HttpError(status, 'x'), RangeError);
    });
  }
});
