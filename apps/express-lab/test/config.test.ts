import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadConfig } from '../src/config';

describe('loadConfig', () => {
  it('defaults PORT to 3001', () => {
    assert.deepEqual(loadConfig({}), { port: 3001 });
  });

  it('reads a valid PORT', () => {
    assert.deepEqual(loadConfig({ PORT: '4000' }), { port: 4000 });
  });

  for (const value of ['0', '70000', 'abc', '3.5', '', ' 3001', '-1']) {
    it(`rejects PORT=${JSON.stringify(value)}`, () => {
      assert.throws(() => loadConfig({ PORT: value }), {
        message: `PORT must be an integer between 1 and 65535, got "${value}"`,
      });
    });
  }
});
