import { NodeEnvironment, validateEnv } from './env.validation';

describe('validateEnv', () => {
  it('applies defaults when optional variables are missing', () => {
    const env = validateEnv({});

    expect(env.NODE_ENV).toBe(NodeEnvironment.Development);
    expect(env.API_PORT).toBe(3000);
  });

  it('converts numeric strings to numbers', () => {
    expect(validateEnv({ API_PORT: '4000' }).API_PORT).toBe(4000);
  });

  it('ignores variables it does not declare', () => {
    const env = validateEnv({ PATH: '/usr/bin' });

    expect(env).not.toHaveProperty('PATH');
  });

  it('rejects an unknown NODE_ENV', () => {
    expect(() => validateEnv({ NODE_ENV: 'staging' })).toThrow(/NODE_ENV/);
  });

  it('rejects an out-of-range port', () => {
    expect(() => validateEnv({ API_PORT: '70000' })).toThrow(/API_PORT/);
  });
});
