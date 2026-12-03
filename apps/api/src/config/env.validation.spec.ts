import { NodeEnvironment, validateEnv } from './env.validation';

const database = {
  DB_HOST: 'localhost',
  DB_NAME: 'job_tracker',
  DB_USER: 'sa',
  DB_PASSWORD: 'secret',
};

describe('validateEnv', () => {
  it('applies defaults when optional variables are missing', () => {
    const env = validateEnv(database);

    expect(env.NODE_ENV).toBe(NodeEnvironment.Development);
    expect(env.API_PORT).toBe(3000);
    expect(env.DB_PORT).toBe(1433);
    expect(env.DB_ENCRYPT).toBe(true);
    expect(env.DB_TRUST_SERVER_CERTIFICATE).toBe(false);
  });

  it('converts numeric and boolean strings', () => {
    const env = validateEnv({
      ...database,
      API_PORT: '4000',
      DB_PORT: '14330',
      DB_ENCRYPT: 'false',
    });

    expect(env.API_PORT).toBe(4000);
    expect(env.DB_PORT).toBe(14330);
    expect(env.DB_ENCRYPT).toBe(false);
  });

  it('ignores variables it does not declare', () => {
    const env = validateEnv({ ...database, PATH: '/usr/bin' });

    expect(env).not.toHaveProperty('PATH');
  });

  it('rejects an unknown NODE_ENV', () => {
    expect(() => validateEnv({ ...database, NODE_ENV: 'staging' })).toThrow(
      /NODE_ENV/,
    );
  });

  it('rejects an out-of-range port', () => {
    expect(() => validateEnv({ ...database, API_PORT: '70000' })).toThrow(
      /API_PORT/,
    );
  });

  it('reports every missing database variable at once', () => {
    expect(() => validateEnv({})).toThrow(
      /DB_HOST[\s\S]*DB_NAME[\s\S]*DB_USER[\s\S]*DB_PASSWORD/,
    );
  });

  it.each(['job-tracker', 'job tracker', 'x]; DROP DATABASE master;--'])(
    'rejects the database name %p',
    (name) => {
      expect(() => validateEnv({ ...database, DB_NAME: name })).toThrow(
        /DB_NAME must contain only letters, digits and underscores/,
      );
    },
  );

  it('rejects boolean values other than "true" and "false"', () => {
    expect(() => validateEnv({ ...database, DB_ENCRYPT: 'yes' })).toThrow(
      /DB_ENCRYPT/,
    );
  });

  describe('DB_TRUST_SERVER_CERTIFICATE', () => {
    it.each([NodeEnvironment.Development, NodeEnvironment.Test])(
      'is allowed when NODE_ENV is %s',
      (nodeEnv) => {
        const env = validateEnv({
          ...database,
          NODE_ENV: nodeEnv,
          DB_TRUST_SERVER_CERTIFICATE: 'true',
        });

        expect(env.DB_TRUST_SERVER_CERTIFICATE).toBe(true);
      },
    );

    it('is rejected when NODE_ENV is production', () => {
      expect(() =>
        validateEnv({
          ...database,
          NODE_ENV: 'production',
          DB_TRUST_SERVER_CERTIFICATE: 'true',
        }),
      ).toThrow(/DB_TRUST_SERVER_CERTIFICATE=true is only allowed/);
    });
  });
});
